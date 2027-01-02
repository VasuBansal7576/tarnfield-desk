"""Produce fictional MIME examples using the independent Python renderer.
Run with the packages listed in independent_forms.py.
"""
from independent_forms import Account, ROOT, FROZEN, eml
from email.parser import BytesParser
from email.policy import SMTP
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
from dataclasses import replace
import xlsxwriter
import json

def renewal(key, account, prior, headers, layout, mode='', scale=1):
    package=BytesParser(policy=SMTP).parsebytes(eml(key,account,
        'Please review our renewal for February. The workbook includes the expiring column for comparison. We need property and general liability as filed.','ah'))
    buf=BytesIO()
    book=xlsxwriter.Workbook(buf,{'in_memory':True})
    book.set_properties({'created': FROZEN.replace(tzinfo=None)})
    tab=book.add_worksheet('Values by term')
    row=3+int(layout[0]==5)
    columns=['Site ID','Location address','ST','Building type',*headers]
    heading=book.add_format({'bold':True,'bg_color':'#103F48','font_color':'#FFFFFF','valign':'vcenter'})
    value=book.add_format({'num_format':'#,##0.000' if scale==1000 else '#,##0','font_color':'#13374F','bold':True})
    tab.write(0,0,'Named insured: '+account.name)
    tab.write(1,0,'Currency: '+('CAD' if mode=='cad' else ('USD thousands' if scale==1000 else 'whole USD')))
    if mode=='exclude':tab.write(2,0,'Do not include the third location until we confirm.')
    tab.set_row(row,25)
    tab.freeze_panes(row+1,1)
    for j,k in enumerate(layout):
        tab.set_column(j,j,30 if k==1 else 23 if k>3 else 17)
        tab.write(row,j,columns[k],heading)
    after=list(account.rows)
    for i,location in enumerate(after):
        items=[*location[0:4], prior[i]/scale, location[4]/scale]
        for j,k in enumerate(layout):
            tab.write(row+1+i,j,items[k],value if k>=4 else None)
    end=row+1+len(after)
    tab.write(end,layout.index(1),'Portfolio TIV',heading)
    for k,total in [(4,sum(prior)),(5,sum(l[-1] for l in after))]:
        j=layout.index(k)
        letter=chr(65+j)
        formula=f'=SUM({letter}{row+2}:{letter}{end})'
        if mode=='short' and k==4:formula=f'=SUM({letter}{row+2}:{letter}{end-1})'
        if mode=='stale' and k==5:total+=100
        tab.write_formula(end,j,formula,value,total/scale)
    if mode=='hidden':tab.set_column(layout.index(4),layout.index(4),14,None,{'hidden':True})
    if mode=='extra':tab.write(3,6,'Supervisor increase to $30m for contents')
    book.close()
    package.add_attachment(buf.getvalue(),maintype='application',subtype='vnd.openxmlformats-officedocument.spreadsheetml.sheet',filename='Property values.xlsx')
    return package.as_bytes()

if __name__=='__main__':
    base=Account(name='Willow Bend Stores',total=9_800_000,style=1,sites=3)
    opening=[4_450_000,3_250_000,2_100_000]
    std=['Expiring TIV 2026','Renewal TIV 2027']
    opts=[
        ('R01',base,opening,std,[0,1,2,3,5,4],'',1),
        ('R02',replace(base,name='Pike Mill Foods',total=10_700_000,style=2),opening,['2026 Insured value','2027 Insured value'],[4,1,3,2,0,5],'',1000),
        ('R03',replace(base,name='Elm Wharf Supply',total=10_000_000,style=0),opening,['TIV (2026)','TIV (2027)'],[5,1,2,4,3,0],'',1000),
        ('R04',base,opening,['2025 TIV','2026 TIV'],[0,1,2,3,4,5],'',1),
        ('R05',base,opening,['2027 TIV','2027 TIV'],[0,1,2,3,4,5],'',1),
        ('R06',base,opening,['2027 prior TIV','Renewal TIV 2026'],[0,1,2,3,4,5],'',1),
        ('R07',base,opening,['2025 TIV','2027 TIV'],[0,1,2,3,4,5],'',1),
        ('R08',base,opening,['2026 Sales','2027 TIV'],[0,1,2,3,4,5],'',1),
        ('R09',base,opening,['2026 Expiring TIV','2027 TIV CAD'],[0,1,2,3,4,5],'',1),
        ('R10',replace(base,amended=400000),opening,std,[0,1,2,3,5,4],'',1),
    ]
    for i,case in enumerate(['hidden','short','stale','extra','cad','exclude'],11):
        opts.append(('R'+str(i),base,opening,std,[0,1,2,3,5,4],case,1))
    with ZipFile(ROOT/'tests/fixtures/renewals.zip','w') as f:
        for case in opts:
            email=renewal(*case)
            if case[0] in ('R01','R02'): (ROOT/'public/samples'/(case[0]+'.eml')).write_bytes(email)
            item=ZipInfo(case[0]+'.eml',date_time=(2026,12,30,14,0,0))
            item.compress_type=ZIP_DEFLATED
            f.writestr(item,email)
