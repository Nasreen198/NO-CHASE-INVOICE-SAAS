"""Reference rules for the follow-up assistant (NOT product code).

A small, readable version of the rules in docs/research/02-invoice-state-machine.md
and docs/prd/payments-mvp-prd-v1.md (currency rules updated to PRD v2.2 / D7 / C9
on 2026-11-22), used by the check scripts so that expected
results in fixtures and acceptance tests are verified by code, not by eye.
"""
import re
from datetime import date, timedelta

AS_OF = date(2026, 11, 20)      # evaluation date used for fixtures and tests
GRACE_DAYS = 3                   # promise grace
FRESH_DAYS = 3                   # payment data freshness limit
MIN_GAP_DAYS = 7                 # minimum days between reminders to a customer

# Currencies (updated 2026-11-22, decisions D7 and C9: worldwide launch, all active ISO 4217
# currencies with 0, 2 or 3 decimals). PRD v1 accepted only a 2-decimal list and rejected JPY/KWD;
# that rule is replaced. This is a SAMPLE of ISO 4217 List One exponents (same source as
# scripts/check_cr09.py); the product loads the full official list.
ISO_EXPONENT = {
    "USD": 2, "EUR": 2, "GBP": 2, "AUD": 2, "NZD": 2, "CAD": 2, "SGD": 2, "INR": 2, "AED": 2, "CHF": 2,
    "ZAR": 2, "HKD": 2, "IDR": 2, "HUF": 2,
    "JPY": 0, "KRW": 0, "VND": 0, "CLP": 0, "ISK": 0, "UGX": 0, "XOF": 0,
    "KWD": 3, "BHD": 3, "OMR": 3, "JOD": 3, "TND": 3, "IQD": 3, "LYD": 3,
}
NOT_MONEY = {"XAU", "XAG", "XPD", "XPT", "XDR", "XTS", "XXX", "XBA", "XBB", "XBC", "XBD", "XSU", "XUA"}
FUND_UNITS = {"BOV", "CHE", "CHW", "COU", "MXV", "USN", "UYI", "XAD", "CLF", "UYW"}
WITHDRAWN = {"HRK", "ANG", "ZWL", "SLL"}
SUPPORTED_CURRENCIES = set(ISO_EXPONENT)          # every listed code with exponent 0/2/3

REASON_HOLDS = {"manual_hold": None, "missing_po": "Missing PO",
                "awaiting_client_approval": "Awaiting client approval",
                "wrong_contact": "Wrong contact", "reopened_needs_review": "Reopened: needs review"}


def d(s):
    return date.fromisoformat(s) if s else None


def balance(r):
    return int(r["total_minor"]) - int(r["paid_minor"]) - int(r["credit_minor"]) + int(r["reversed_minor"])


def position(due, today):
    """not_due / due_today / overdue, plus days late."""
    if today < due:
        return "not_due", 0
    if today == due:
        return "due_today", 0
    return "overdue", (today - due).days


def chase_gate(r, tenant, today=AS_OF):
    """Return (allowed, reason). Tenant check first, then G1..G10; first failure wins."""
    if r["tenant_id"] != tenant:                                        # G11
        return False, "Wrong tenant"
    if r["lifecycle_status"] != "open":                                 # G1
        return False, f"Not open ({r['lifecycle_status']})"
    if balance(r) <= 0:                                                 # G2
        return False, "Nothing owed"
    if position(d(r["due_date"]), today)[0] != "overdue":               # G3
        return False, "Not due"
    if r["dispute_status"] == "open":                                   # G4
        return False, "Disputed"
    h = r["hold_reason"]                                                # G5
    if h == "manual_hold" and r["hold_until"] and today <= d(r["hold_until"]):
        return False, "On hold"
    if h in REASON_HOLDS and REASON_HOLDS[h]:
        return False, REASON_HOLDS[h]
    if r["promise_date"] and today <= d(r["promise_date"]) + timedelta(days=GRACE_DAYS):   # G6
        return False, "Promised"
    if r["claimed_paid_on"]:                                            # G7
        return False, "Client says paid: checking"
    if not r["contact_email"]:                                          # G8
        return False, "Contact problem: no email"
    if r["contact_opted_out"] == "true":
        return False, "Contact opted out"
    if (today - d(r["payments_imported_on"])).days > FRESH_DAYS:        # G9
        return False, "Payment data stale"
    if r["last_reminder_on"] and (today - d(r["last_reminder_on"])).days < MIN_GAP_DAYS:  # G10
        return False, "Reminded recently"
    return True, ""


def parse_currency(value):
    """Return (code, error). Case-insensitive, trimmed; any active ISO 4217 money currency."""
    v = (value or "").strip().upper()
    if not v:
        return None, "currency is required"
    if not re.fullmatch(r"[A-Z]{3}", v):
        return None, "Invalid currency code"
    if v in NOT_MONEY:
        return None, "Not a currency (ISO N.A. unit)"
    if v in FUND_UNITS:
        return None, "Fund/accounting unit not accepted"
    if v in WITHDRAWN:
        return None, "Currency withdrawn"
    if v not in SUPPORTED_CURRENCIES:
        return None, "Invalid currency code"
    return v, None


def parse_amount(value, currency="USD"):
    """'2500.00' -> 250000 for USD; '1500' -> 1500 for JPY; '12.345' -> 12345 for KWD.
    Digits, optional dot, at most the currency's ISO decimals; no separators or symbols."""
    exp = ISO_EXPONENT[currency]
    v = (value or "").strip()
    pattern = r"\d+" if exp == 0 else rf"\d+(\.\d{{1,{exp}}})?"
    if not re.fullmatch(pattern, v):
        if exp == 0:
            return None, f"{currency} has no decimal places, e.g. 1500"
        if exp == 3:
            return None, "Use digits and a dot with at most 3 decimals, e.g. 12.345"
        return None, "Use digits and a dot, e.g. 2500.00"
    whole, _, frac = v.partition(".")
    return int(whole) * 10 ** exp + (int((frac + "0" * exp)[:exp]) if exp else 0), None


def derive_due(issue, terms_days, due=None):
    """Return (due_date, error) from issue date + terms, checking agreement if both given."""
    calc = issue + timedelta(days=terms_days) if terms_days is not None else None
    if due and calc and due != calc:
        return None, "due_date and terms_days disagree"
    result = due or calc
    if result and result < issue:
        return None, "due_date before issue_date"
    return result, None


def payment_currency_ok(invoice_currency, payment_currency):
    if payment_currency != invoice_currency:
        return f"Payment currency must match invoice currency ({invoice_currency})"
    return None
