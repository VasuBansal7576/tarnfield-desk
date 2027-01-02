"""Build an independent document family with Python 3.12, reportlab 4.5.1,
and XlsxWriter 3.3.7. No dependency on the desk, the JS sample builder or
its expected fields. Checked-in MIME files run without Python. Fiction only.
"""
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import format_datetime
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import json
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
import xlsxwriter

ROOT = Path(__file__).resolve().parents[1]
FROZEN = datetime(2026,12,30,14,20,tzinfo=timezone.utc)
PAPER, DARK, LIGHT, INK, PIN = '#FFFFFF','#102F38','#EFF4F1','#253945','#BB512F'
STYLE = ('ARCH', 'GROVE', 'RIVER')
CITIES = [('74 Birch Avenue, Erie', 'PA'), ('603 Ash Street, Toledo','OH'), ('11 Canal Court, Akron','OH'), ('9 West Lane, Muncie','IN'),('51 Walker Road, Parma','OH')]
@dataclass(frozen=True)
class Account:
    name: str = 'Juniper Row Markets'
    total: int = 9_800_000
    style: int = 0
    sites: int = 3
    gl: int = 1_000_000
    aggregate: int = 4_000_000
    construction: str = 'Masonry'
    first_state: str = 'PA'
    edition: int = 1
    loss_age: int = 12
    loss_years: int = 5
    condition: str = ''
    industry: str = 'Retail trade'
    amended: int = 0
    @property
    def rows(self):
        others = [1_750_000,2_100_000,925_000,1_125_000][:self.sites-1]
        values = [self.total-sum(others)+self.amended]+others
        return [(f'{i+1:02}', CITIES[i][0], self.first_state if not i else CITIES[i][1],
                 self.construction if not i else 'Steel', value)
                for i,value in enumerate(values)]

def money(a,mode):
    return [f'USD {a:,}.00', f'{a:,} USD',f'${a:,}'][mode].replace('¤','$')

def paper(x: Account,loss=False):
    mode=x.style
    buf=BytesIO()
    c=canvas.Canvas(buf,pagesize=(612,792),invariant=True,pageCompression=True)
    c.setTitle('Carrier loss details' if loss else 'Business insurance request')
    c.setAuthor('Windlass Mutual • Simulation' if loss else 'Harbor Street • Simulation')
    ink=HexColor(DARK if not loss else '#313949')
    accent=HexColor('#287466' if not loss else '#645BAF')
    def line(x1,y,x2,color=LIGHT,weight=.85):
        c.setStrokeColor(HexColor(color))
        c.setLineWidth(weight)
        c.line(x1,y,x2,y)
    def say(text,x0,y,size=11,bold=False,col=None,right=False):
        c.setFont('Helvetica-Bold' if bold else 'Helvetica',size)
        c.setFillColor(col or ink)
        (c.drawRightString if right else c.drawString)(x0,y,str(text))
    def stamp(title,n,total):
        c.setFillColor(ink)
        c.rect(0,710,612,82,stroke=0,fill=1)
        c.setFillColor(accent)
        c.rect(0,710,12,82,stroke=0,fill=1)
        say('WINDLASS   /   MUTUAL' if loss else 'HARBOR   /   STREET',42,746,16,True,HexColor(PAPER))
        say('CARRIER OPERATIONS' if loss else 'BROKER SERVICES',570,747,9,True,HexColor(PAPER),True)
        say(title,42,651,24,True)
        say('US commercial lines     /     '+STYLE[mode]+'     /     Revision '+str(x.edition),42,626,10,False,accent)
        line(42,597,570,'#CEDBD4')
        line(42,76,570,'#CEDBD4')
        say('Fictional risk   /   For evaluation only',42,51,9)
        say(f'{n} of {total}',570,51,9,True,accent,True)
    def output(items):
        # Simulate three unrelated PDF export orders. A visible table(row, value)
        # may be serialized in two entire columns or as one line per field.
        if mode==0:
            for i,(label,value) in enumerate(items):
                line(42,518-i*44,570)
            for i,(label,value) in reversed(list(enumerate(items))):
                say(value,302,533-i*44,12,True)
            for i,(label,value) in enumerate(items):
                say(label,43,533-i*44,11)
        elif mode==1:
            for i,(label,value) in enumerate(items):
                say(label+': '+value,47,545-i*44,12,True)
                line(42,528-i*44,562)
        else:
            for i,(label,value) in enumerate(items):
                say(label.upper()+':',49,539-i*44,10)
                say(value,558,539-i*44,12,True,accent,True)
                line(42,524-i*44,570)
    def label(*ys):
        return ys[mode]
    entity=label('Applicant name','First named insured','Legal entity')
    named = (entity,x.name)
    if not loss:
        stamp('Retail package request',1,2)
        output([named,
            (label('Requested lines','Coverage lines','Lines of insurance'),label('Property & GL','Property / General liability','Commercial property + GL')),
            (label('Nature of business','Primary business','Business description'), x.industry),
            (label('Effective date','Policy effective','Inception date'),label('02/14/2027','February 14, 2027','2027-02-14')),
            ('Producer','Harbor Street Partners'),
            ('Annual receipts',money(31_200_000,mode))])
        say('See page two for the requested limits.',45,188,11,True,accent)
        c.showPage()
        stamp('Values and limits',2,2)
        limits = [named if x.condition!='identity' else (entity,x.name+' Holdings'),
              (label('CGL each occurrence','GL occurrence limit','General liability per occurrence'),money(x.gl,mode)),
              (label('Aggregate limit (GL)','General aggregate','GL aggregate'),money(x.aggregate,mode)),
              (label('Total property value (USD)','TIV (USD)','Total insured value (TIV)'),money(x.total,mode))]
        if x.condition=='duplicate':limits.append(('Total insured value',money(x.total-1000,mode)))
        if x.condition=='missing':limits[-1]=(limits[-1][0],'')
        if x.condition=='fractional':limits[-1]=(limits[-1][0],f'\u0024{x.total:,.0f}.50')
        if x.condition=='foreign':limits[-1]=(limits[-1][0],f'CAD {x.total:,}')
        output(limits)
        if x.condition=='competing':say('Revised TIV is USD 19,700,000, pending confirmation.',45,350,10,True)
        if x.condition=='units':say('All amounts in thousands of dollars.',45,350,10,True)
        if x.condition=='twoAmounts':say('$12,000,000',465,533-3*44,11,True)
        say('Submitted electronically. Page one contains the policy term.',45,183,10,True,accent)
    else:
        stamp('Loss experience statement',1,1)
        through=FROZEN.date()-timedelta(days=x.loss_age)
        start=through.replace(year=through.year-x.loss_years)
        def fmt(d):
            return [d.strftime('%m/%d/%Y'),d.strftime('%b %d, %Y'),d.isoformat()][mode]
        output([('Policyholder',x.name),
            ('Lines covered','Property and GL'), ('Date issued',fmt(through)),
            ('Experience from',fmt(start)), ('Period end',fmt(through)),
            ('Loss count','1'), ('Paid to date',money(5800,mode)), ('Total reserves',money(1900,mode)),
            ('Total incurred',money(9700 if x.condition=='badReserve' else 7700,mode))])
        if x.condition=='badClaim':say('No losses were reported.',45,125,11,True)
    c.showPage()
    c.save()
    return buf.getvalue()

def sov(x:Account):
    output=BytesIO()
    book=xlsxwriter.Workbook(output,{'in_memory':True})
    book.set_properties({'created':datetime(2026,12,25,8),'author':'Harbor Street • Fictional account'})
    sheet=book.add_worksheet(['FY27','Insured Properties','Property 2027'][x.style])
    sheet.hide_gridlines(2)
    heading=book.add_format({'bg_color':DARK,'font_color':PAPER,'bold':True,'valign':'vcenter'})
    currency=book.add_format({'num_format':'#,##0.000' if x.style==1 else '#,##0', 'font_color':DARK})
    band=book.add_format({'font_color':DARK,'bold':True,'bg_color':LIGHT,'num_format':'#,##0.000' if x.style==1 else '#,##0'})
    labels=[['Property ID','Location address','ST','Construction type','Location TIV'],
            ['Location #','Address','Risk state','Building type','TIV'],
            ['Site no.','Premises address','State code','Structure type','Total insured value (USD)']][x.style]
    order=[[1,0,4,3,2],[4,1,2,0,3],[3,0,1,2,4]][x.style]
    start=[4,6,3][x.style]
    left=[0,1,0][x.style]
    index=lambda i:left+order.index(i)
    scale=1000 if x.style==1 else 1
    sheet.write(0,left,'Named insured: '+x.name,band)
    sheet.write(1,left,'Currency: CAD' if x.condition=='nonUSD' else 'Amounts in USD thousands' if scale>1 else 'Currency: USD')
    if x.condition=='aside':sheet.write(2,left,'Exclude location 02 for the new term')
    for i,label in enumerate(labels):
        sheet.set_column(index(i),index(i),[14,42,15,23,30][i])
        sheet.write(start,index(i),label,heading)
    sheet.set_row(start,26)
    sheet.freeze_panes(start+1,0)
    for j,values in enumerate(x.rows,start+1):
        sheet.set_row(j,22)
        for i,v in enumerate(values):
            if i==4:sheet.write_number(j,index(i),v/scale,currency)
            elif x.condition=='blankType' and i==3 and j==start+1: continue
            else:sheet.write(j,index(i),v)
    end=start+1+x.sites
    sheet.write(end,index(1),'Grand total',band)
    col=chr(65+index(4))
    last=end-1 if x.condition=='subtotal' else end
    value=sum(r[-1] for r in x.rows)
    if x.condition=='cache':value-=10
    sheet.write_formula(end,index(4),f'=SUM(\u0024{col}\u0024{start+2}:\u0024{col}\u0024{last})',band,value/scale)
    if x.condition=='hidden':sheet.set_row(start+1,22,None,{'hidden':True})
    if x.condition=='tab':book.add_worksheet('Acquisition - pending')
    if x.condition=='unlisted':sheet.write(start+1,index(4)+7,900000)
    if x.condition=='ambiguousHeader':sheet.write(start,index(1),'Additional property value')
    book.close()
    return output.getvalue()

def eml(key,x:Account,note,parts='ash',prev=None,minute=0):
    m=EmailMessage(policy=SMTP)
    m['From']='Zoe Quinn <zoe@harborstreet.example>'
    m['To']='Applications <intake@tarnfield.example>'
    m['Subject']=('Re: ' if prev else '')+x.name+' | Feb 14 | retail property and GL'
    m['Message-ID']='<'+key+'@harborstreet.example>'
    if prev:m['In-Reply-To']='<'+prev+'@harborstreet.example>'
    m['Date']=format_datetime(FROZEN+timedelta(minutes=minute))
    m.set_content('Hi Maya,\n\n'+note+'\n\nThanks,\nZoe Quinn\nHarbor Street Partners')
    if 'a' in parts:m.add_attachment(paper(x),maintype='application',subtype='pdf',filename='Retail request.pdf')
    if 's' in parts:m.add_attachment(sov(x),maintype='application',subtype='vnd.openxmlformats-officedocument.spreadsheetml.sheet',filename='Building values.xlsx')
    if 'h' in parts:m.add_attachment(paper(x,True),maintype='application',subtype='pdf',filename='Experience.pdf')
    if parts:m.set_boundary('HS_TF_'+key)
    return m.as_bytes()

if __name__=='__main__':
    sample_dir=ROOT/'public'/'samples'
    x=Account()
    new=replace(x,edition=2,gl=3_000_000,construction='Wood frame')
    samples=[
      ('J01',x,'Please review the attached retail submission for February. We need property and general liability as filed.','ash',None,0),
      ('J01C',x,'The survey at 74 Birch Avenue confirms wood frame, not masonry.\nWe need $3,000,000 per occurrence for GL. The property values have not changed.','', 'J01',35),
      ('J01S',new,'Please use the attached corrected schedule. The revised application will follow tomorrow.','s','J01C',63),
      ('J01A',new,'Please use the attached corrected application. I confirm the GL limit of $3,000,000 per occurrence.','a','J01S',95),
      ('J01D',new,'Attached are both corrected forms. Please use the revised application and location schedule.','as','J01C',71)]
    for sample in samples:(sample_dir/(sample[0]+'.eml')).write_bytes(eml(*sample))
    conditions=['','identity','missing','duplicate','competing','fractional','foreign','units',
                'badReserve','badClaim','nonUSD','aside','blankType','subtotal','cache','hidden',
                'tab','unlisted','ambiguousHeader','expired','short','different','outOfGuide','high','chief','boundary']
    manifest=[]
    with ZipFile(ROOT/'tests'/'fixtures'/'outside.zip','w') as z:
        for style in range(3):
            for j,condition in enumerate(conditions+(['twoAmounts'] if style==0 else [])):
                key='EF-'+str(style+1)+f'{j+1:02}'
                company=['Coastline','Daphne','Foxwell'][style]+' '+['Supply','Textiles','Equipment','Goods','Trading'][j%5]
                opts={'sites':2+(j+style)%4, 'condition':condition,'style':style,'name':company}
                if condition=='expired':opts['loss_age']=91
                if condition=='short':opts['loss_years']=4
                if condition=='different':opts['amended']=80_000
                if condition=='outOfGuide':opts['first_state']='KY'
                if condition=='high':opts['total']=10_000_001
                if condition=='chief':opts['total']=50_000_001
                if condition=='boundary':opts.update(total=10_000_000,loss_age=90)
                account=Account(**opts)
                raw=eml(key,account,'Please review the attached application, values and loss history for February.')
                info=ZipInfo(key+'.eml',(2026,12,30,14,20,0))
                z.writestr(info,raw,compress_type=ZIP_DEFLATED)
                manifest.append(dict(id=key,layout=STYLE[style],test=condition or 'as filed',sites=opts['sites'],
                    authority={'':'underwriter','outOfGuide':'referral','high':'senior','chief':'chief','boundary':'underwriter'}.get(condition,'stop'),
                    total=account.total))
    (ROOT/'tests'/'fixtures'/'outside.json').write_text(json.dumps(manifest,indent=2)+'\n')
