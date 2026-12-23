"""Promo card admin errors; routes/admin_promos.py maps each to its status."""
from __future__ import annotations


class PromoCardError(Exception):
    status = 400

    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class UnknownCard(PromoCardError):
    status = 404


class InvalidCard(PromoCardError):
    status = 422


class DuplicateCode(PromoCardError):
    status = 409
