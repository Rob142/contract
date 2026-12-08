"""Add five image files to each local demo expert's public portfolio.

Only accounts named ``검수 expert <digits>`` or ``테스트 디자이너`` are touched.
The script is idempotent and leaves all other accounts and cards alone.
"""

import io
import re
import secrets

from PIL import Image, ImageDraw
from sqlalchemy import select

from app.core.storage import get_storage
from app.db.models import (
    Attachment,
    FreelancerProfile,
    PortfolioAsset,
    PortfolioItem,
    Project,
    StoredFile,
    User,
)
from app.db.session import get_sessionmaker
from app.services.portfolio_publication import public_cards


def mock_image(owner_index: int, image_index: int) -> bytes:
    palettes = [
        ("#e8e7e3", "#222c35", "#de7c5a"),
        ("#e5ebeb", "#184c4b", "#d3aa70"),
        ("#f0e9e2", "#583e59", "#b67a97"),
        ("#e5e8ef", "#313f6a", "#ddad62"),
    ]
    background, ink, accent = palettes[owner_index % len(palettes)]
    image = Image.new("RGB", (960, 720), background)
    draw = ImageDraw.Draw(image)
    shift = image_index * 31
    draw.rounded_rectangle((75, 65, 885, 655), radius=36, fill="#ffffff")
    draw.rounded_rectangle((115, 110, 845, 420), radius=24, fill=ink)
    draw.ellipse((455 - shift, 145, 715 - shift, 405), fill=accent)
    draw.rounded_rectangle((150 + shift, 170, 400 + shift, 365), radius=26, outline="#ffffff", width=10)
    draw.rounded_rectangle((115, 475, 565 + shift, 505), radius=15, fill=ink)
    draw.rounded_rectangle((115, 530, 390 + shift, 550), radius=10, fill=accent)
    draw.rounded_rectangle((115, 575, 705 - shift, 593), radius=9, fill=background)
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def seed() -> int:
    storage = get_storage()
    created = 0
    with get_sessionmaker()() as db:
        profiles = db.execute(
            select(FreelancerProfile, User)
            .join(User, User.id == FreelancerProfile.id)
            .where(FreelancerProfile.published.is_(True))
        ).all()
        for profile, user in profiles:
            is_qa_expert = re.fullmatch(r"검수 expert \d+", user.name) is not None
            is_demo_designer = user.name == "테스트 디자이너"
            if not (is_qa_expert or is_demo_designer) or public_cards(db, user.id):
                continue
            existing_card = db.scalar(
                select(PortfolioItem)
                .where(PortfolioItem.owner_id == user.id)
                .order_by(PortfolioItem.created_at)
            )
            if is_demo_designer:
                if (
                    existing_card is None
                    or existing_card.status != "ready"
                    or existing_card.visibility != "public"
                ):
                    continue
                item = existing_card
                project = db.get(Project, item.project_id)
            else:
                if existing_card is not None:
                    continue
                project = db.scalar(
                    select(Project).where(Project.owner_id == user.id).order_by(Project.created_at)
                )
                if project is None:
                    continue
                item = PortfolioItem(
                    owner_id=user.id,
                    project_id=project.id,
                    title=f"[검수용] {profile.payload.get('headline') or project.name}",
                    description="화면 검수를 위한 가상 작업 사례입니다.",
                    job_type=project.job_type,
                    status="ready",
                    visibility="public",
                    share_slug=secrets.token_urlsafe(18),
                )
                db.add(item)
                db.flush()
            if project is None:
                continue
            existing_assets = len(
                db.scalars(select(PortfolioAsset).where(PortfolioAsset.item_id == item.id)).all()
            )
            for index in range(5):
                image = mock_image(created, index)
                stored = storage.put(user.id, io.BytesIO(image), 5 * 1024 * 1024)
                file = StoredFile(
                    owner_id=user.id,
                    storage_kind=stored.storage_kind,
                    object_key=stored.object_key,
                    size_bytes=stored.size_bytes,
                    sha256=stored.sha256,
                    mime_type="image/png",
                    original_name=f"qa-portfolio-{index + 1}.png",
                )
                db.add(file)
                db.flush()
                attachment = Attachment(
                    owner_id=user.id,
                    project_id=project.id,
                    kind="deliverable",
                    title=f"[검수용] 작업 이미지 {index + 1}",
                    file_id=file.id,
                )
                db.add(attachment)
                db.flush()
                db.add(
                    PortfolioAsset(
                        item_id=item.id,
                        attachment_id=attachment.id,
                        position=existing_assets + index,
                    )
                )
                if index == 0 and item.cover_attachment_id is None:
                    item.cover_attachment_id = attachment.id
            db.commit()
            created += 1
    return created


if __name__ == "__main__":
    print(f"Created {seed()} compliant QA expert portfolios.")
