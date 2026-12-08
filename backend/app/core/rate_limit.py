"""요청 횟수 제한 (프로세스 메모리 기반).

API 프로세스가 하나일 때만 정확하다. 여러 프로세스로 늘리면 DB나 Redis 기반으로 바꾼다.
"""

import threading
import time
from collections import deque
from dataclasses import dataclass


@dataclass(frozen=True, eq=False)
class Attempt:
    recorded_at: float


class SlidingWindowLimiter:
    _SWEEP_THRESHOLD = 1000
    _MAX_KEYS = 10000

    def __init__(self, max_attempts: int, window_seconds: int) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, deque[Attempt]] = {}
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[Attempt] | None:
        attempts = self._attempts.get(key)
        if attempts is None:
            return None
        while attempts and now - attempts[0].recorded_at >= self.window_seconds:
            attempts.popleft()
        if not attempts:
            self._attempts.pop(key, None)
            return None
        return attempts

    def _sweep(self, now: float) -> None:
        for k in list(self._attempts):
            self._prune(k, now)
        while len(self._attempts) > self._MAX_KEYS:
            self._attempts.pop(next(iter(self._attempts)), None)

    def is_blocked(self, key: str) -> bool:
        with self._lock:
            attempts = self._prune(key, time.monotonic())
            return attempts is not None and len(attempts) >= self.max_attempts

    def record_failure(self, key: str) -> None:
        with self._lock:
            now = time.monotonic()
            if len(self._attempts) > self._SWEEP_THRESHOLD:
                self._sweep(now)
            attempts = self._prune(key, now)
            if attempts is None:
                attempts = deque()
                self._attempts[key] = attempts
            attempts.append(Attempt(now))

    def allow_and_record(self, key: str) -> bool:
        """허용 횟수 이내면 기록하고 True, 초과면 False를 반환한다."""
        return self.claim((key, self.max_attempts)) is not None

    def claim(self, *limits: tuple[str, int]) -> Attempt | None:
        """Reserve every applicable slot under the same lock."""
        with self._lock:
            now = time.monotonic()
            if len(self._attempts) > self._SWEEP_THRESHOLD:
                self._sweep(now)
            for key, limit in limits:
                if len(self._prune(key, now) or ()) >= limit:
                    return None
            attempt = Attempt(now)
            for key, _ in limits:
                self._attempts.setdefault(key, deque()).append(attempt)
            return attempt

    def release(self, key: str, attempt: Attempt) -> None:
        with self._lock:
            attempts = self._prune(key, time.monotonic())
            if attempts is not None and attempt in attempts:
                attempts.remove(attempt)
                if not attempts:
                    self._attempts.pop(key, None)

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._attempts.clear()
            else:
                self._attempts.pop(key, None)
