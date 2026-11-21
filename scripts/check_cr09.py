"""Reference tests for change request 09 (all ISO 4217 currencies).

A small, readable model of the proposed rule: store amount_minor (integer) using the
currency's ISO 4217 exponent; accept exponents 0/2/3; reject non-money and fund codes.
The exponent sample below is taken from ISO 4217 List One (published 2026-09-17), as
reported in docs/research/09-change-request-global-whatsapp-stack.md. It is a sample,
not the full table; the product will load the full official list.

Run from the project folder:  python scripts/check_cr09.py
"""
import re
import sys
from decimal import Decimal

# sample of ISO 4217 exponents (List One)
EXPONENT = {"USD": 2, "EUR": 2, "INR": 2, "GBP": 2, "IDR": 2, "IRR": 2, "HUF": 2, "ZWG": 2, "XCG": 2,
            "JPY": 0, "KRW": 0, "VND": 0, "CLP": 0, "ISK": 0, "UGX": 0, "XOF": 0,
            "BHD": 3, "KWD": 3, "OMR": 3, "JOD": 3, "TND": 3, "IQD": 3, "LYD": 3,
            "CLF": 4, "UYW": 4}
NOT_MONEY = {"XAU", "XAG", "XPD", "XPT", "XDR", "XTS", "XXX", "XBA", "XBB", "XBC", "XBD", "XSU", "XUA"}
FUND_UNITS = {"BOV", "CHE", "CHW", "COU", "MXV", "USN", "UYI", "XAD", "CLF", "UYW"}
WITHDRAWN = {"HRK": "2023-01", "ANG": "2025-03", "ZWL": "2024-09", "SLL": "2023-12"}

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" -- {detail}" if detail else ""))


def parse(amount: str, currency: str):
    """Return (amount_minor, error) for a new invoice."""
    cur = (currency or "").strip().upper()
    if cur in NOT_MONEY:
        return None, "Not a currency (ISO N.A. unit)"
    if cur in FUND_UNITS:
        return None, "Fund/accounting unit not accepted"
    if cur in WITHDRAWN:
        return None, f"Currency withdrawn ({WITHDRAWN[cur]})"
    if cur not in EXPONENT:
        return None, "Unknown currency code"
    exp = EXPONENT[cur]
    pattern = r"\d+" if exp == 0 else rf"\d+(\.\d{{1,{exp}}})?"
    if not re.fullmatch(pattern, (amount or "").strip()):
        return None, f"Use digits with at most {exp} decimals"
    return int(Decimal(amount.strip()).scaleb(exp)), None


def to_decimal_string(amount_minor: int, currency: str) -> str:
    exp = EXPONENT[currency]
    return str(Decimal(amount_minor).scaleb(-exp).quantize(Decimal(1).scaleb(-exp))) if exp else str(amount_minor)


check("USD '12.5' -> 1250 (2 decimals)", parse("12.5", "USD") == (1250, None))
check("JPY '1500' -> 1500 (0 decimals)", parse("1500", "JPY") == (1500, None))
check("JPY '1500.5' rejected (no decimals allowed)", parse("1500.5", "JPY")[0] is None)
check("KWD '12.345' -> 12345 (3 decimals)", parse("12.345", "KWD") == (12345, None))
check("KWD '12.3456' rejected (max 3 decimals)", parse("12.3456", "KWD")[0] is None)
check("lowercase ' bhd ' accepted", parse("1.500", " bhd ") == (1500, None))
check("XAU (gold) rejected as not money", parse("1", "XAU") == (None, "Not a currency (ISO N.A. unit)"))
check("XTS (testing code) rejected", parse("1", "XTS")[0] is None)
check("CLF rejected in MVP (4-decimal fund unit)", parse("1.2345", "CLF") == (None, "Fund/accounting unit not accepted"))
check("HRK rejected for new invoices (withdrawn 2023-01)", parse("10.00", "HRK")[1].startswith("Currency withdrawn"))
check("unknown 'ABC' rejected", parse("10", "ABC") == (None, "Unknown currency code"))
check("round-trip KWD 12345 -> '12.345'", to_decimal_string(12345, "KWD") == "12.345")
check("round-trip JPY 1500 -> '1500'", to_decimal_string(1500, "JPY") == "1500")
check("round-trip USD 1250 -> '12.50'", to_decimal_string(1250, "USD") == "12.50")

MAX_SAFE = 2 ** 53 - 1
PG_BIGINT_MAX = 2 ** 63 - 1
irr_100m_usd_minor = 100_000_000 * 1_115_000 * 100   # ~USD 100M in IRR at ~1,115,000 IRR/USD, 2 decimals
check("IRR invoice of ~USD 100M exceeds JS Number safe integer (so API uses strings)", irr_100m_usd_minor > MAX_SAFE)
check("...but fits in Postgres bigint", irr_100m_usd_minor < PG_BIGINT_MAX)
check("string transport keeps it exact", int(str(irr_100m_usd_minor)) == irr_100m_usd_minor)

passed = sum(results)
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
