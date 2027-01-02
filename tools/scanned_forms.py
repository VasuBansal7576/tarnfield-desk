"""Produce two synthetic image-only mail packets with different column layout,
term, type of business and amount from the original field-test scans.
Run directly with the dependencies in independent_forms.py plus PyMuPDF.
The application never imports this file or a key for its answers.
"""
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import format_datetime
from pathlib import Path
from io import BytesIO
import pymupdf
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from independent_forms import FROZEN, paper, Account


def raster(title, pages):
    document = pymupdf.open()
    for fields in pages:
        page = document.new_page(width=612,height=792)
        page.insert_text((47,74),title, fontname='hebo',fontsize=20)
        for i, (name,value) in enumerate(fields):
            page.insert_text((47,137+41*i),name,fontsize=14)
            page.insert_text((277,137+41*i),value,fontsize=14)
    out=BytesIO()
    saved=canvas.Canvas(out,pagesize=(612,792),invariant=True,pageCompression=True)
    saved.setAuthor('Synthetic broker desk')
    for page in document:
        png=page.get_pixmap(matrix=pymupdf.Matrix(2.4,2.4),colorspace=pymupdf.csGRAY).tobytes()
        saved.drawImage(ImageReader(BytesIO(png)),0,0,width=612,height=792)
        saved.showPage()
    saved.save()
    return out.getvalue()


def packet(different):
    client='Sumac Kitchen Supply'
    app=raster('Commercial insurance application',[
        [('Applicant',client),('Industry','Retail trade'),('Coverage requested','Property and GL'),
         ('Policy period','03/01/27 to 03/01/28'),('Annual sales','$19,500,000')],
        [('Named insured',client),('GL per occurrence','$1,000,000'),('GL aggregate','$3,000,000'),
         ('Total insured value (USD)','$7,900,000' if different else '$7,300,000'),
         ('Valuation','Replacement cost'),('Application status','Signed 12/17/26')]])
    schedule=raster('Schedule of values',[
        [('Client',client),('Term','2027/28'),('Currency','USD'),('Expiring premium','$54,120')],
        [('Client',client),('Insured locations',''),
         ('Elm / Steel','10 Main Street, Dayton OH'),('Building + contents','$3,400,000 + $700,000'),
         ('Oak / Masonry','94 South Road, Erie PA'),('Building + contents','$2,700,000 + $500,000'),
         ('Total property value','$7,300,000')]])
    key='S02' if different else 'S01'
    m=EmailMessage(policy=SMTP)
    m['Date']=format_datetime(FROZEN)
    m['From']='Avery Cruz <avery@evergreen.example>'
    m['To']='Desk <intake@tarnfield.example>'
    m['Subject']='Kitchen retail stores - March renewal'
    m['Message-ID']='<'+key+'@evergreen.example>'
    m.set_content('Can you review the two stores for property and GL?\n\nAvery Cruz')
    for name,body in [('Stores.pdf',schedule),('Retail.pdf',app),('Claims.pdf',paper(Account(name=client),True))]:
        m.add_attachment(body,maintype='application',subtype='pdf',filename=name)
    m.set_boundary('EVERGREEN_TF_'+key)
    output=Path(__file__).resolve().parents[1]/'public'/'samples'/(key+'.eml')
    output.write_bytes(m.as_bytes())


if __name__=='__main__':
    packet(False)
    packet(True)
