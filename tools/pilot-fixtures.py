"""Optional rebuild of the fixed, synthetic exercise packet.
Python 3.12, ReportLab 4.5.1 and XlsxWriter 3.3.7. No network, no Tarnfield imports.
Always write to a new path. The independent review key lives in tests/fixtures.
"""
import datetime as dt
from email.message import EmailMessage
from email.policy import SMTP
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
import xlsxwriter

# Reference, applicant, street, requested amount, schedule amounts, report issue, construction.
BOOK = [
    ('KB-42', 'Dovetail Hardware', 'Maple Lane', 10000000, [3425000, 4600000, 1975000], '2026-11-12', 'Steel'),
    ('KB-86', 'Larkspur Mercantile', 'Briar Street', 9880000, [2600000, 6260000, 1420000], '2026-11-24', 'Masonry'),
    ('KB-19', 'Fieldstone Outfitters', 'Tulip Road', 11560000, [3440000, 6090000, 2030000], '2026-09-24', 'Steel'),
    ('KB-63', 'Garnet House Supply', 'Pine Court', 9585000, [3100000, 4035000, 2450000], '2026-10-16', 'Wood frame'),
    ('KB-24', 'Marchland Stores', 'Holly Place', 9975000, [3915000, 3940000, 2120000], '2026-10-01', 'Masonry'),
    ('KB-65', 'Silo Bridge Trading', 'Rose Way', 9775000, [2160000, 5535000, 2530000], '2026-12-08', 'Steel'),
    ('KB-76', 'Clover Ridge Tools', 'Sage Street', 10820000, [4080000, 4015000, 2725000], '2026-09-21', 'Masonry'),
    ('KB-36', 'North Cross Home', 'Garden Lane', 9620000, [3250000, 3870000, 2500000], '2026-12-17', 'Wood frame'),
]


def printed(name, ref, rows, loss=False):
    sink = BytesIO()
    pdf = Canvas(sink, pagesize=(600, 472), invariant=1)
    title = 'Carrier experience report' if loss else 'Commercial package request'
    pdf.setTitle(title)
    pdf.setAuthor('Northbend Mutual' if loss else 'Kite Bay Partners')
    accent = '#275787' if loss else '#156052'
    pdf.setFillColor(HexColor(accent))
    pdf.rect(0, 421, 600, 51, stroke=0, fill=1)
    pdf.setFillColorRGB(1, 1, 1)
    pdf.setFont('Helvetica-Bold', 11.5)
    pdf.drawString(26, 441, 'NORTHBEND   /   MUTUAL' if loss else 'KITE BAY   /   PARTNERS')
    pdf.setFont('Helvetica', 11)
    pdf.drawRightString(575, 441, 'Ref. ' + ref)
    pdf.setFillColor(HexColor('#122B39'))
    pdf.setFont('Helvetica-Bold', 20)
    pdf.drawString(26, 386, title)
    for i, (k, v) in enumerate([('Named insured', name)] + rows):
        y = 348 - i * 33
        pdf.setStrokeColor(HexColor('#CFD9DB'))
        pdf.line(26, y - 11, 575, y - 11)
        pdf.setFillColor(HexColor('#465967'))
        pdf.setFont('Helvetica', 12)
        pdf.drawString(26, y, k)
        pdf.setFillColor(HexColor('#142D35'))
        pdf.setFont('Helvetica-Bold', 12)
        pdf.drawString(265, y, v)
    pdf.setFont('Helvetica', 10)
    pdf.setFillColor(HexColor('#5D7078'))
    pdf.drawString(26, 18, 'Training copy   /   Fictional information')
    pdf.drawRightString(575, 18, '1 of 1')
    pdf.save()
    return sink.getvalue()


def workbook(name, street, values, construction):
    buf = BytesIO()
    book = xlsxwriter.Workbook(buf, {'in_memory': True})
    book.set_properties({'created': dt.datetime(2026, 12, 30, 9, 30), 'author': 'Kite Bay Partners'})
    sheet = book.add_worksheet('Premises')
    blue = book.add_format({'bg_color': '#174C60', 'font_color': 'white', 'bold': True})
    money = book.add_format({'num_format': '$#,##0'})
    for i, size in enumerate([12, 31, 9, 20, 20]):
        sheet.set_column(i, i, size)
    sheet.write('A1', name + ' / Property schedule')
    sheet.write('A2', 'Currency: USD')
    sheet.write_row('A4', ['Loc ID', 'Location address', 'ST', 'Construction', 'Site TIV'], blue)
    for i, (address, state, kind) in enumerate([
        ('90 ' + street + ', Toledo', 'OH', 'Masonry'),
        ('28 ' + street + ', Muncie', 'IN', construction),
        ('57 ' + street + ', Erie', 'PA', 'Steel'),
    ]):
        sheet.write_row(4 + i, 0, [str(i + 1), address, state, kind])
        sheet.write_number(4 + i, 4, values[i], money)
    sheet.write('B8', 'Scheduled total')
    sheet.write_formula('E8', '=SUM(E5:E7)', money, sum(values))
    book.close()
    return buf.getvalue()


def packet(ref, name, street, amount, values, issued, construction):
    rows = [
        ('Coverage requested', 'Property and General Liability'),
        ('Business activity', 'Retail trade'),
        ('Proposed effective date', '2027-02-01'),
        ('Annual sales', '$25,600,000'),
        ('GL per occurrence', '$1,000,000'),
        ('Total insured value (USD)', '$' + format(amount, ',')),
        ('General aggregate', '$2,000,000'),
        ('Broker', 'Kite Bay Partners'),
    ]
    losses = [
        ('Coverage', 'Property and GL'),
        ('Issued on', issued),
        ('Loss history from', '2021' + issued[4:]),
        ('Valued through', issued),
        ('Number of claims', '0'),
        ('Paid claims (USD)', '$0'),
        ('Open reserves (USD)', '$0'),
        ('Total incurred USD', '$0'),
    ]
    mail = EmailMessage(policy=SMTP)
    mail['From'] = 'Will Hayes <will.hayes@kitebay.example>'
    mail['To'] = 'intake@tarnfield.example'
    mail['Message-ID'] = '<' + ref.lower() + '@kitebay.example>'
    mail['Date'] = 'Wed, 30 Dec 2026 09:30:00 -0500'
    mail['Subject'] = f'{name} | February placement'
    mail.set_content(f'Hi Maya,\n\nPlease review the property and liability submission for {name}. The forms and the carrier report are attached.\n\nThanks,\nWill Hayes')
    for path, kind, content in [
        ('Package request.pdf', 'pdf', printed(name, ref, rows)),
        ('Statement of values.xlsx', 'vnd.openxmlformats-officedocument.spreadsheetml.sheet', workbook(name, street, values, construction)),
        ('Carrier report.pdf', 'pdf', printed(name, ref, losses, True)),
    ]:
        mail.add_attachment(content, maintype='application', subtype=kind, filename=path)
    mail.set_boundary('north_' + ref)
    return mail.as_bytes()


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[2] == '--example':
        sample = ('KB-90', 'Granite Mill Goods', 'Meadow Road', 10240000, [3630000, 4290000, 2320000], '2026-12-02', 'Masonry')
        with Path(sys.argv[1]).open('xb') as out:
            out.write(packet(*sample))
        sys.exit(0)
    with ZipFile(Path(sys.argv[1]), 'x') as out:
        for row in BOOK:
            part = ZipInfo(row[0] + '.eml', date_time=(2026, 12, 30, 14, 30, 0))
            out.writestr(part, packet(*row), compress_type=ZIP_DEFLATED)
