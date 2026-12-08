"""LLM API base URL SSRF validation."""

import ipaddress
import socket
from typing import Literal, NoReturn
from urllib.parse import urlsplit

from app.core.config import get_settings
from app.core.errors import AppError

Mode = Literal["commercial", "local"]

_ALWAYS_BLOCKED_HOSTS = {
    "0.0.0.0",  # noqa: S104
    "metadata",
    "metadata.google.internal",
    "instance-data",
}
_INTERNAL_SERVICE_HOSTS = {"db", "api", "worker", "web", "migrate", "postgres", "redis"}
_LOCAL_NAMED_HOSTS = {"localhost", "host.docker.internal"}


class UnsafeApiBaseError(ValueError):
    """Raised when an LLM api_base URL fails SSRF safety validation."""


def _reject(message: str, *, field: str, raise_app_error: bool) -> NoReturn:
    if raise_app_error:
        raise AppError(422, "invalid_api_base", message, {"fields": [field]})
    raise UnsafeApiBaseError(message)


def _check_ip(
    ip: ipaddress.IPv4Address | ipaddress.IPv6Address,
    *,
    mode: Mode,
    host_allowed: bool,
    field: str,
    raise_app_error: bool,
) -> None:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
        _reject(
            "link-local, multicast, or unspecified addresses are not allowed",
            field=field,
            raise_app_error=raise_app_error,
        )
    if host_allowed:
        return
    if mode == "commercial":
        if not ip.is_global:
            _reject(
                "private or loopback addresses are not allowed for commercial models",
                field=field,
                raise_app_error=raise_app_error,
            )
    else:
        if ip.is_loopback:
            return
        if ip.is_private or ip.is_reserved:
            _reject(
                "non-loopback private addresses are not allowed unless explicitly configured",
                field=field,
                raise_app_error=raise_app_error,
            )


def is_loopback_destination(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower().rstrip(".")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        # Classify only the well-known name. Other DNS names can resolve elsewhere later.
        if host != "localhost":
            return False
        try:
            addresses = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
        except socket.gaierror:
            return False
        return bool(addresses) and all(
            ipaddress.ip_address(str(info[4][0]).split("%", 1)[0]).is_loopback for info in addresses
        )
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    return address.is_loopback


def validate_api_base(
    url: str | None,
    *,
    mode: Mode,
    field: str = "api_base",
    raise_app_error: bool = True,
) -> str | None:
    settings = get_settings()
    local_development = settings.environment in ("local", "test")
    cleaned = (url or "").strip()
    if not cleaned:
        # A saved override can be cleared, but shared inference must have an approved destination.
        if mode == "local" and not local_development and not raise_app_error:
            _reject("local inference host is not approved", field=field, raise_app_error=raise_app_error)
        return None

    try:
        parsed = urlsplit(cleaned)
        port = parsed.port
    except ValueError:
        _reject("api_base must include a valid host and port", field=field, raise_app_error=raise_app_error)
    if parsed.scheme.lower() not in {"http", "https"}:
        _reject("api_base must use http or https", field=field, raise_app_error=raise_app_error)
    if parsed.username is not None or parsed.password is not None:
        _reject("api_base must not include credentials", field=field, raise_app_error=raise_app_error)
    if not parsed.hostname:
        _reject("api_base must include a valid host", field=field, raise_app_error=raise_app_error)

    host = (parsed.hostname or "").lower().rstrip(".")
    allowed_hosts = {h.strip().lower().rstrip(".") for h in settings.allowed_llm_hosts if h.strip()}
    host_allowed = host in allowed_hosts
    if mode == "local" and settings.local_llm_api_base:
        try:
            configured = urlsplit(settings.local_llm_api_base.strip())
            configured_port = configured.port
            if configured_port is None:
                configured_port = 443 if configured.scheme == "https" else 80
            effective_port = port if port is not None else (443 if parsed.scheme == "https" else 80)
            configured_host = (configured.hostname or "").lower().rstrip(".")
            host_allowed = host_allowed or (
                host == configured_host
                and effective_port == configured_port
                and host not in _INTERNAL_SERVICE_HOSTS
            )
        except ValueError:
            pass

    if host in _ALWAYS_BLOCKED_HOSTS:
        _reject("this host is not allowed", field=field, raise_app_error=raise_app_error)

    if host in _INTERNAL_SERVICE_HOSTS and not host_allowed:
        _reject("internal service hostnames are not allowed", field=field, raise_app_error=raise_app_error)

    if mode == "local" and not local_development and not host_allowed:
        _reject("local inference host is not approved", field=field, raise_app_error=raise_app_error)

    try:
        literal_ip = ipaddress.ip_address(host)
    except ValueError:
        literal_ip = None

    if literal_ip is not None:
        _check_ip(
            literal_ip,
            mode=mode,
            host_allowed=host_allowed,
            field=field,
            raise_app_error=raise_app_error,
        )
        return cleaned

    if mode == "commercial" and host in _LOCAL_NAMED_HOSTS and not host_allowed:
        _reject(
            "local hostnames are not allowed for commercial models",
            field=field,
            raise_app_error=raise_app_error,
        )

    local_host_allowed = host_allowed or (mode == "local" and host in _LOCAL_NAMED_HOSTS)
    try:
        infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except socket.gaierror:
        infos = []
    if not infos and not local_host_allowed:
        _reject("api_base host could not be resolved", field=field, raise_app_error=raise_app_error)

    for info in infos:
        addr_raw = str(info[4][0]).split("%", 1)[0]
        try:
            resolved_ip = ipaddress.ip_address(addr_raw)
        except ValueError:
            continue
        _check_ip(
            resolved_ip,
            mode=mode,
            host_allowed=local_host_allowed,
            field=field,
            raise_app_error=raise_app_error,
        )

    return cleaned
