"""공개 포트폴리오 카드의 사진 요건을 한곳에서 확인한다."""

from uuid import UUID

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from app.db.models import Attachment, PortfolioAsset, PortfolioItem, StoredFile

MIN_PORTFOLIO_PHOTOS = 5
PHOTO_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}


def public_assets(item_id: UUID) -> Select[tuple[Attachment, StoredFile]]:
    return (
        select(Attachment, StoredFile)
        .join(PortfolioAsset, PortfolioAsset.attachment_id == Attachment.id)
        .join(PortfolioItem, PortfolioItem.id == PortfolioAsset.item_id)
        .outerjoin(StoredFile, StoredFile.id == Attachment.file_id)
        .where(
            PortfolioItem.id == item_id,
            Attachment.kind == "deliverable",
            Attachment.owner_id == PortfolioItem.owner_id,
            Attachment.project_id == PortfolioItem.project_id,
            or_(
                Attachment.file_id.is_(None),
                (StoredFile.owner_id == PortfolioItem.owner_id) & StoredFile.deleted_at.is_(None),
            ),
        )
    )


def photo_count(db: Session, item_id: UUID) -> int:
    photos = public_assets(item_id).where(StoredFile.mime_type.in_(PHOTO_TYPES))
    return db.scalar(select(func.count()).select_from(photos.subquery())) or 0


def public_cards(db: Session, owner_id: UUID) -> list[PortfolioItem]:
    """전문가 검색에 표시할 수 있는 전체 공개 카드만 반환한다."""
    candidates = db.scalars(
        select(PortfolioItem)
        .where(
            PortfolioItem.owner_id == owner_id,
            PortfolioItem.status == "ready",
            PortfolioItem.visibility == "public",
            PortfolioItem.share_slug.is_not(None),
        )
        .order_by(PortfolioItem.created_at.desc())
    )
    return [item for item in candidates if photo_count(db, item.id) >= MIN_PORTFOLIO_PHOTOS]


def first_photo_id(db: Session, item: PortfolioItem) -> UUID | None:
    photo_ids = db.scalars(
        public_assets(item.id)
        .with_only_columns(Attachment.id)
        .where(StoredFile.mime_type.in_(PHOTO_TYPES))
        .order_by(PortfolioAsset.position)
    ).all()
    if len(photo_ids) < MIN_PORTFOLIO_PHOTOS:
        return None
    if item.cover_attachment_id is not None and item.cover_attachment_id in photo_ids:
        return item.cover_attachment_id
    return photo_ids[0]
