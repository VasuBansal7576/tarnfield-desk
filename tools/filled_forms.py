"""Fictional commercial package forms. Output is regular PDF, XLSX and MIME.
No application or evaluator import. The field names are deliberately opaque.
Run from the project root with the same dependencies as independent_forms.py.
"""
from email import message_from_bytes, policy
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from io import BytesIO
from dataclasses import replace
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from independent_forms import Account, eml, ROOT

# Deliberately include handwritten controls over a stale text layer and additional
# conditions away from any labelled field. No key is embedded in the application.
tests = [
    ('Typed application', 9_620_000, 'typed'),
    ('Typing covers an old limit', 9_620_000, 'overprint'),
    ('Separate excess stock value', 9_620_000, 'loose'),
    ('Flat printout', 9_620_000, 'flat'),
    ('Increased values in reverse order', 18_000_000, 'reverse'),
    ('Typed total crosses chief threshold', 50_000_001, 'large'),
    ('Two columns with a prefilled total', 10_000_000, 'partial'),
    ('Value on the form disagrees with the schedule', 9_620_000, 'wrong'),
    ('Changed liability limit over printed one', 9_620_000, 'gl'),
    ('Form total has cents', 9_620_000, 'cents'),
    ('Non-USD total', 9_620_000, 'foreign'),
    ('Missing business description', 9_620_000, 'blank'),
    ('Hidden total field', 9_620_000, 'hidden'),
    ('Two totals in different fields', 9_620_000, 'double'),
    ('Repeated field over another control', 9_620_000, 'overlay'),
    ('Added instruction in a margin', 9_620_000, 'margin'),
    ('Value outside the form with no currency sign', 9_620_000, 'bare'),
    ('Value of stock in another currency', 9_620_000, 'euros'),
    ('Note on page one', 9_620_000, 'note'),
    ('Expired limit is labelled', 9_620_000, 'prior'),
    ('Requested value appears in a comment', 9_620_000, 'comment'),
    ('Stray instruction in an editable memo', 9_620_000, 'memo'),
    ('Different face and stored amounts', 9_620_000, 'appearance'),
    ('Amendment on page two', 9_620_000, 'supplement'),
    ('Same-year additional property', 9_620_000, 'annex'),
    ('Included premium is separate', 9_620_000, 'premium'),
    ('Applicant typed beneath another entity', 9_620_000, 'identity'),
    ('Unfinished form with no total', 9_620_000, 'empty'),
]
def pdf(x,case):
    out=BytesIO()
    c=canvas.Canvas(out,pagesize=(612,792),invariant=True,pageCompression=1)
    c.setTitle('Property and liability request')
    ink,gray,brick,light,rule=[HexColor(s) for s in ['#112F44','#586975','#B74429','#F0F4F9','#C6D0D9']]
    dark=HexColor('#083948')
    def printat(t,px,py,sz=11,bold=False,color=ink):
        c.setFont('Helvetica-Bold' if bold else 'Helvetica',sz)
        c.setFillColor(color)
        c.drawString(px,py,t)
    def line(x,y,w,col=rule,h=.7):
        c.setStrokeColor(col)
        c.setLineWidth(h)
        c.line(x,y,x+w,y)
    def page(n):
        line(38,751,540,ink,2)
        printat('HARBOR STREET  /  COMMERCIAL',38,730,10,True)
        printat('PACKAGE      0'+str(n)+'    /    02',470,730,10,True,gray)
        printat('Coverage request' if n==1 else 'Property and liability',38,665,28,True)
        printat('Please use full dollars. Sign any changes separately.',38,638,11,False,gray)
        printat('RETAIL   /   2027',467,639,11,True,brick)
        line(38,68,540)
        printat('HSP    14.01     |     For carrier review',38,45,9,False,gray)
        printat('ILLUSTRATIVE FORM',476,45,9,True,gray)
    def heading(n,t,y):
        printat(n,38,y,11,True,brick)
        printat(t,67,y,13,True)
        line(38,y-10,540,dark,1)
    def control(tag,t,v,y,pos=38,w=535,flat=False):
        printat(t.upper(),pos,y,9,True,gray)
        def typed(name,val,hidden=False):
            c.acroForm.textfield(name=name,tooltip='Entry '+name,value=val,fillColor=light,textColor=ink,
               x=pos,y=y-35,width=w,height=28,borderWidth=.5,borderColor=rule,fontName='Helvetica',fontSize=12,
               annotationFlags='hidden' if hidden else 'print')
        def printed(val):
            printat(val,pos+6,y-24,12,True)
            line(pos,y-35,w)
        if flat:
            printed(v)
        else:
            if tag=='n47' and case=='overprint':printed('$9,620,000')
            if tag=='n23' and case=='gl':printed('$1,000,000')
            if tag=='n12' and case=='identity':printed('Linden Home Markets')
            typed(tag,v,hidden=case=='hidden' and tag=='n47')
            if tag=='n47' and case=='overlay':typed('r19','$18,400,000')
    static=case in ('flat','loose','bare','euros','margin','note','prior','comment','memo','supplement','annex','premium')
    def plain(t,v,y):
        printat(t,40,y,10,True,gray)
        printat(v,300,y,12,True)
        line(38,y-11,540)
    page(1)
    heading('01','Who is applying',589)
    form=[('n12','Named insured','West Branch Goods' if case=='identity' else x.name,550,38,535),
          ('n77','Producer','Harbor Street Partners',476,38,250),
          ('n93','Effective date','02/14/2027',476,319,254),
          ('n09','Industry','' if case=='blank' else 'Retail trade',402,38,250),
          ('n62','Annual sales','$32,700,000',402,319,254)]
    heading('02','Request',303)
    form.append(('n70','Coverage requested','Property and general liability',262,38,535))
    if static or case=='partial':
        for i,d in enumerate(form):plain(d[1],d[2],550-i*43 if i<5 else 248)
    else:
        for d in (reversed(form) if case=='reverse' else form):control(*d)
    if case=='note':printat('IMPORTANT   /   Client says to hold off pending lender approval.',38,177,11,True)
    if case=='comment':c.textAnnotation('Include $2,500,000 of consigned goods.', Rect=(43,164,60,181))
    if case=='memo':control('n18','Remarks','Do not quote until we call you.',188)
    printat('Requested limits appear on page two.',38,102,11,False,gray)
    c.showPage()
    page(2)
    heading('03','Property',589)
    total={'overprint':'$12,620,000','wrong':'$9,260,000','cents':'$9,620,000.20','foreign':'CAD 9,620,000','empty':''}.get(case,'$'+format(x.total,','))
    occ='$2,000,000' if case=='gl' else '$1,000,000'
    heading('04','General liability',392)
    if static:
        plain('Total insured value (USD)',total,531)
        plain('GL per occurrence',occ,345)
        plain('GL aggregate','$4,000,000',292)
    else:
        control('n47','Total insured value (USD)',total,545)
        control('n23','GL per occurrence',occ,349,38,250)
        control('n82','GL aggregate','$4,000,000',349,319,254)
        if case=='double':control('n74','Total property value','$19,000,000',471)
    if case=='loose':plain('Stock in transit - additional','$1,400,000',472)
    if case=='bare':plain('Corrected property amount','12,850,000',472)
    if case=='euros':plain('Extra inventory limit','EUR 1,400,000',472)
    if case=='margin':printat('Please omit the Erie property for this term.',38,472,11,True)
    if case=='prior':plain('Expiring property limit','$8,200,000',472)
    if case=='premium':plain('Estimated premium','$71,600',472)
    if case=='supplement':printat('Broker addendum. Substitute $14.2m for the property amount above.',38,180,10,True)
    if case=='annex':printat('Also include a second distribution center. Amount to follow.',38,180,10,True)
    printat('Limits are per the signed request. Refer questions to the agency.',38,102,11,False,gray)
    c.showPage()
    c.save()
    data=out.getvalue()
    if case=='appearance':
        old=b'/V ($9,620,000)'
        assert data.count(old)==1
        # An editor saved the field without refreshing its appearance. The
        # visible and stored figures differ even though the form still opens.
        data=data.replace(old,b'/V ($8,620,000)')
    return data
def message(i,case,n):
    key=f'FILL-{i:02}'
    x=Account(name='Linden Home Markets',total=n)
    m=message_from_bytes(eml(key,x,'Please review the application and schedule as filed.','sh'),policy=policy.SMTP)
    m.add_attachment(pdf(x,case),maintype='application',subtype='pdf',filename='Package request.pdf')
    return m.as_bytes()
if __name__=='__main__':
    dest=ROOT/'tests'/'fixtures'/'filled.zip'
    with ZipFile(dest,'w') as z:
        for i,(name,n,case) in enumerate(tests,1):
            data=message(i,case,n)
            z.writestr(ZipInfo(f'FILL-{i:02}.eml',(2026,12,30,10,0,0)),data,ZIP_DEFLATED)
    for key in ['FILL-01','FILL-02','FILL-22','FILL-23']:
        with ZipFile(dest) as z:(ROOT/'public'/'samples'/(key+'.eml')).write_bytes(z.read(key+'.eml'))
    x=Account(name='Linden Home Markets',total=9_620_000)
    follow=eml('FILL-22R',x,'You may resume work and quote the property as filed.','', 'FILL-22',48)
    (ROOT/'public'/'samples'/'FILL-22R.eml').write_bytes(follow)
    for key,previous,value in [('FILL-23R','FILL-23',9_620_000),('FILL-23L','FILL-23',8_620_000),('FILL-02R','FILL-02',9_620_000)]:
        corrected=replace(x,total=value,edition=2)
        match=value==x.total
        words='Please use the attached replacement application. The current schedule stands.' if match else 'Please use the attached corrected application and schedule. Both replace the earlier versions.'
        m=message_from_bytes(eml(key,corrected,words,'a' if match else 'as',previous,35),policy=policy.SMTP)
        app=next(m.iter_attachments())
        app.set_content(pdf(corrected,'typed'),maintype='application',subtype='pdf')
        app.add_header('Content-Disposition','attachment',filename='Package request.pdf')
        (ROOT/'public'/'samples'/(key+'.eml')).write_bytes(m.as_bytes())
    print(len(tests),'packages')
