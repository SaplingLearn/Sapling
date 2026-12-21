"""The Sapling Journal's article contract (the /news articles on the landing
site), mirroring `frontend/src/lib/landing/journalArticles.ts`.

The wire shape is the frontend's own, camelCase keys included: `cat` (the DB
column is `category`) and `publishedAt` (an ISO `YYYY-MM-DD`). Bodies are typed
blocks, never markup, so the article page owns all presentation. A block is a
heading, a paragraph, a list or an image (`img`: a site path, its alt text and
an optional caption). The motif
set belongs to the frontend (`components/journal/ArticleArt.tsx`), so a motif
is any short name here.

`JournalArticle` is what GET /api/journal serves; `JournalArticleWrite` is the
admin upsert body (everything but the slug, which is the path, plus
`published`). The table's CHECKs
(`db/migrations/20261210040046_journal_articles.sql`) hold the same slug,
category, art and body-is-an-array rules.
"""
from __future__ import annotations

import datetime as dt
from typing import Annotated, Literal, Optional, Union, get_args

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, SerializerFunctionWrapHandler, field_validator, model_serializer

ArticleCategory = Literal["founding", "perspective", "product", "release"]
CATEGORIES: tuple[str, ...] = get_args(ArticleCategory)

#: Lowercase kebab: the URL segment of /news/[slug] and the table's key.
SLUG_PATTERN = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"
SLUG_MAX = 120

TAG_MAX = 40
TITLE_MAX = 200
DECK_MAX = 600
TEXT_MAX = 5000
ITEM_MAX = 1000
ITEMS_MAX = 50
BLOCKS_MAX = 200
SRC_MAX = 500
ALT_MAX = 300
CAPTION_MAX = 300
MOTIF_MAX = 40
STYLE_MAX = 40


def _nonblank(v: str) -> str:
    """Refuse whitespace-only text: the frontend drops an article holding
    any, so saving one would make a published post vanish from /news."""
    if not v.strip():
        raise ValueError("must not be blank")
    return v


NonBlank = Annotated[str, AfterValidator(_nonblank)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class HeadingBlock(_Strict):
    t: Literal["h2"]
    text: NonBlank = Field(min_length=1, max_length=TEXT_MAX)


class ParagraphBlock(_Strict):
    t: Literal["p"]
    text: NonBlank = Field(min_length=1, max_length=TEXT_MAX)


class ListBlock(_Strict):
    t: Literal["ul"]
    items: list[Annotated[NonBlank, Field(min_length=1, max_length=ITEM_MAX)]] = Field(
        min_length=1, max_length=ITEMS_MAX,
    )


def _site_path(v: str) -> str:
    """Only site paths (`/journal-founding.png`): the frontend renders images
    with next/image, which has no remotePatterns, so an external URL would
    fail to render."""
    if v.startswith("/") and not v.startswith("//"):
        return v
    raise ValueError("src must be a site path (/...)")


SitePath = Annotated[str, Field(min_length=1, max_length=SRC_MAX), AfterValidator(_site_path)]


class ImageBlock(_Strict):
    """An image in the body (a screenshot, a photograph), drawn at the
    article's width in the 16/10 box the hero uses."""

    t: Literal["img"]
    src: SitePath
    #: What the image shows, for a reader who cannot see it. Required.
    alt: NonBlank = Field(min_length=1, max_length=ALT_MAX)
    #: Optional line under the image. Omitted from the wire when unset.
    caption: Optional[NonBlank] = Field(default=None, min_length=1, max_length=CAPTION_MAX)

    @model_serializer(mode="wrap")
    def _omit_unset_caption(self, handler: SerializerFunctionWrapHandler) -> dict:
        data = handler(self)
        if data.get("caption") is None:
            data.pop("caption", None)
        return data


ArticleBlock = Annotated[
    Union[HeadingBlock, ParagraphBlock, ListBlock, ImageBlock], Field(discriminator="t"),
]


class PhotoArt(_Strict):
    kind: Literal["photo"]
    #: A site path (`/journal-founding.png`), by the same rule as a body image.
    src: SitePath


class MotifArt(_Strict):
    kind: Literal["motif"]
    motif: NonBlank = Field(min_length=1, max_length=MOTIF_MAX)
    #: Optional art style for this post's drawing (the frontend owns the set,
    #: `components/journal/styles.ts`; an unknown name falls back to the
    #: site default). Omitted from the wire when unset.
    style: Optional[NonBlank] = Field(default=None, min_length=1, max_length=STYLE_MAX)

    @model_serializer(mode="wrap")
    def _omit_unset_style(self, handler: SerializerFunctionWrapHandler) -> dict:
        data = handler(self)
        if data.get("style") is None:
            data.pop("style", None)
        return data


ArticleArt = Annotated[Union[PhotoArt, MotifArt], Field(discriminator="kind")]


class _ArticleFields(_Strict):
    tag: str = Field(min_length=1, max_length=TAG_MAX)
    cat: ArticleCategory
    publishedAt: dt.date
    art: ArticleArt
    title: str = Field(min_length=1, max_length=TITLE_MAX)
    deck: str = Field(min_length=1, max_length=DECK_MAX)
    body: list[ArticleBlock] = Field(default_factory=list, max_length=BLOCKS_MAX)

    @field_validator("tag", "title", "deck")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("must not be blank")
        return v


class JournalArticle(_ArticleFields):
    """One article as the frontend reads it."""

    slug: str = Field(pattern=SLUG_PATTERN, max_length=SLUG_MAX)


class JournalArticleWrite(_ArticleFields):
    """The admin upsert body. The slug is the path; one in the body must match it."""

    slug: Optional[str] = None
    published: bool = False


class AdminJournalArticle(JournalArticle):
    """An article as the admin list shows it: drafts included."""

    published: bool
    createdAt: Optional[str] = None
    updatedAt: Optional[str] = None
