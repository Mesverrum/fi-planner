"""Rebuild the three data files in src/ from Robert Shiller's ie_data.xls.

    pip install xlrd
    python tools/build_market_data.py [path/to/ie_data.xls]

Without a path, downloads the current file from https://shillerdata.com. Afterwards run
`node tests/engine.test.mjs --print` and put the value it prints in CHECK_EXPECTED in src/App.tsx.

src/engine/tape.csv    One row per calendar year. Stocks, bonds and CPI all run December to December, from Shiller's
                       monthly averages. 1871 has no prior December, so it runs from January (11 months).
                       Stocks: S&P composite with dividends reinvested. Bonds: 10-year Treasury total return.
src/eras/history.csv   January conditions since 1881, for "Markets like today".
src/eras/capeRef.csv   The newest month in the file, for the same section.
"""
import csv
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

import xlrd

SRC = Path(__file__).resolve().parent.parent / "src"
P, D, CPI, GS10, RTR, CAPE, ECY, REAL_BOND = 1, 2, 4, 6, 9, 12, 16, 18  # columns in the "Data" sheet


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=90).read()


def workbook():
    if len(sys.argv) > 1:
        return Path(sys.argv[1]).read_bytes()
    link = re.search(r'href="([^"]*ie_data[^"]*\.xls[^"]*)"', get("https://shillerdata.com/").decode("utf-8", "replace"), re.I).group(1)
    return get("https:" + link if link.startswith("//") else link)


def num(v):
    return v if isinstance(v, float) else None


sheet = xlrd.open_workbook(file_contents=workbook()).sheet_by_name("Data")
heads = [" ".join(str(sheet.cell_value(r, c)).strip() for r in range(1, 8)) for c in range(sheet.ncols)]
for col, word in ((P, "P"), (D, "Dividend"), (CPI, "CPI"), (GS10, "GS10"), (RTR, "Total Return"), (CAPE, "CAPE"), (ECY, "Excess"), (REAL_BOND, "Real Total Bond")):
    assert word.split()[-1] in heads[col], f"column {col} is {heads[col]!r}, expected {word}: the sheet layout changed"
m, r = [], 8
while r < sheet.nrows and str(sheet.cell_value(r, 0)).strip():
    m.append([num(v) for v in sheet.row_values(r)])
    r += 1
at = lambda year, month: (year - 1871) * 12 + month - 1
name = lambda i: f"{1871 + i // 12}-{i % 12 + 1:02d}"


def write(path, header, rows):
    with open(SRC / path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)
    print(path, len(rows), "rows, last", rows[-1])


tape, year = [], 1871
while at(year, 12) < len(m) and None not in (m[at(year, 12)][D], m[at(year, 12)][REAL_BOND]):
    a, b = m[max(0, at(year, 1) - 1)], m[at(year, 12)]
    infl = b[CPI] / a[CPI]
    tape.append([year, round(b[RTR] / a[RTR] * infl - 1, 6), round(b[REAL_BOND] / a[REAL_BOND] * infl - 1, 6), round(a[CPI], 4), round(b[CPI], 4)])
    year += 1
write("engine/tape.csv", ["year", "stocks_nominal", "bonds_nominal", "cpi_start", "cpi_end"], tape)

built, hist, year = date.today().isoformat(), [], 1881
while at(year, 1) < len(m) and m[at(year, 1)][CAPE]:
    i = at(year, 1)
    x, c = m[i], lambda back: m[i - back][CPI]
    infl = x[CPI] / c(12) - 1
    hist.append([year, round(x[CAPE], 3), round(x[ECY], 5), round(x[GS10], 2), round(x[GS10] - m[i - 36][GS10], 2), round(infl, 5),
                 round(infl - (c(36) / c(48) - 1), 5), round((x[RTR] / m[i - 60][RTR]) ** 0.2 - 1, 5), built])
    year += 1
write("eras/history.csv", ["year", "cape", "excess_cape_yield", "gs10_pct", "gs10_change_3y_pts", "inflation_yoy", "inflation_change_3y", "real_total_return_prior_5y", "built"], hist)

last = max(i for i, x in enumerate(m) if x[CAPE])
div = max(i for i, x in enumerate(m) if x[D])
x = m[last]
write("eras/capeRef.csv", ["ref_month", "cape", "sp500_price", "excess_cape_yield", "gs10_pct", "dividend_yield", "dividend_month", "source", "built", "note"],
      [[name(last), round(x[CAPE], 3), x[P], round(x[ECY], 5), x[GS10], round(m[div][D] / m[div][P], 5), name(div), "Shiller ie_data.xls", built, "The newest month is provisional in Shiller's file."]])
