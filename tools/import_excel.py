import json, warnings
warnings.filterwarnings("ignore")
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string as ci
import sys
if len(sys.argv)<4: sys.exit("Pemakaian: python import_excel.py FILE.xlsm NOMOR_KELAS(1-6) OUT.sql")
SRC=sys.argv[1]; KELAS=int(sys.argv[2]); OUT=sys.argv[3]
wb=load_workbook(SRC,keep_vba=True,data_only=True)
def num(v):
    return float(v) if isinstance(v,(int,float)) and not isinstance(v,bool) else None
def txt(v):
    if v is None: return ""
    s=str(v).strip()
    return "" if s in ("0","-") else s
ds=wb["DATA SEKOLAH"]
sek={"nama":txt(ds["D4"].value),"npsn":str(ds["D5"].value or ""),"alamat":txt(ds["D7"].value),
 "kelurahan":txt(ds["D9"].value),"kecamatan":txt(ds["D10"].value),"kota":txt(ds["D11"].value),
 "kepsek":txt(ds["D15"].value),"ktam_kepsek":str(ds["D16"].value or ""),
 "walas":txt(ds["D17"].value),"ktam_walas":str(ds["D18"].value or ""),
 "kelas":txt(ds["D19"].value),"fase":txt(ds["D20"].value),"semester":txt(ds["D21"].value),
 "tahun":txt(ds["D22"].value),"tempat_tgl":txt(ds["D23"].value),
 "kktp":[{"min":ds["P10"].value,"teks":ds["N10"].value},{"min":ds["P11"].value,"teks":ds["N11"].value},
         {"min":ds["P12"].value,"teks":ds["N12"].value},{"min":0,"teks":ds["N13"].value}]}
ik=wb["INTRAKURIKULER"]
mapel=[]
for n in range(1,16):
    nm=txt(ik.cell(8+n,4).value)
    if nm: mapel.append({"id":KELAS*100+n,"n":n,"nama":nm})
# siswa
dsw=wb["DATA SISWA"]; cat=wb["CATATAN"]
siswa=[]
for i in range(30):
    r=10+i
    if not dsw.cell(r,6).value: continue
    siswa.append({"id":KELAS*1000+len(siswa)+1,"idx":i,"no":len(siswa)+1,"nis":str(dsw.cell(r,4).value or ""),"nisn":str(dsw.cell(r,5).value or ""),
      "nama":str(dsw.cell(r,6).value).strip(),"panggilan":txt(dsw.cell(r,7).value),"jk":txt(dsw.cell(r,8).value),
      "s":txt(dsw.cell(r,ci("AI")).value),"i":txt(dsw.cell(r,ci("AJ")).value),"a":txt(dsw.cell(r,ci("AK")).value),
      "catatan":txt(cat.cell(5+i,4).value)})
# tp + nilai
tps=[]; nilai=[]; labels={}
for m in mapel:
    n=m["n"]; gid=m["id"]
    lp=wb[f"LPTP {n}"] if f"LPTP {n}" in wb.sheetnames else wb[f"LPTP {n} "]
    for lm in range(6):
        base=8+lm*5; lmn=txt(lp.cell(base,4).value)
        for k in range(5):
            t=txt(lp.cell(base+k,7).value)
            slot=lm*5+k
            if t: tps.append({"mapel_id":gid,"slot":slot,"lm":lmn,"teks":t})
    asn=wb[f"ASESMEN {n}"]
    labels[gid]=[ (txt(asn.cell(18,c).value) or None) for c in range(ci("AP"),ci("AV")+1)]
    dn=wb[f"D{n}"]
    for s in siswa:
        f={str(j):num(dn.cell(16+s["idx"],4+j).value) for j in range(20)}
        f={k:v for k,v in f.items() if v is not None}
        sm=[num(asn.cell(20+s["idx"],c).value) for c in range(ci("AP"),ci("AV")+1)]
        sas=num(asn.cell(20+s["idx"],ci("AY")).value)
        fa={}
        for b in range(6):
            for k in range(5):
                v=num(asn.cell(20+s["idx"],6+b*6+k).value)
                if v is not None: fa[str(b*5+k)]=v
        nilai.append({"siswa_id":s["id"],"mapel_id":gid,"f":f,"fa":fa,"s":sm,"sas":sas})
for m in mapel: m["labels"]=labels[m["id"]]
# validasi vs sheet NA
na=wb["NA"]; bad=0; tot=0
def avg(a):
    a=[x for x in a if x is not None]; return sum(a)/len(a) if a else None
for nl in nilai:
    sv=na.cell(8+(nl["siswa_id"]%1000)-1,5+(nl["mapel_id"]%100)-1).value
    blocks=[avg([nl["fa"].get(str(b*5+k)) for k in range(5)]) for b in range(6)]
    naf=avg(blocks); na_s=avg(nl["s"]); parts=[x for x in [naf,na_s,nl["sas"]] if x is not None]
    mine=sum(parts)/len(parts) if parts else None
    if isinstance(sv,(int,float)) and mine is not None:
        tot+=1
        if abs(sv-mine)>0.01: bad+=1
print("kelas",KELAS,"| mapel",len(mapel),"siswa",len(siswa),"tp",len(tps),"nilai",len(nilai),"| cek vs NA:",tot-bad,"cocok,",bad,"beda")
json.dump({"sekolah":sek,"mapel":mapel,"siswa":siswa,"tp":tps,"nilai":nilai},open(OUT+".json","w"),ensure_ascii=False)
def q(s): return "'"+str(s).replace("'","''")+"'"
def j(o): return q(json.dumps(o,ensure_ascii=False))+"::jsonb"
L=["-- SEED dari file Excel. JANGAN di-upload ke GitHub (berisi data siswa). Jalankan hanya di Supabase SQL Editor.","begin;",
 f"insert into sekolah(id,data) values (1,{j({k:v for k,v in sek.items() if k not in ('kelas','fase','walas','ktam_walas')})}) on conflict (id) do nothing;",
 f"insert into kelas(id,nama,fase,walas,ktam_walas) values ({KELAS},{q(sek['kelas'])},{q(sek['fase'])},{q(sek['walas'])},{q(sek['ktam_walas'])}) on conflict (id) do update set nama=excluded.nama,fase=excluded.fase,walas=excluded.walas,ktam_walas=excluded.ktam_walas;"]
for m in mapel: L.append(f"insert into mapel(id,kelas_id,nama,labels) values ({m['id']},{KELAS},{q(m['nama'])},{j(m['labels'])}) on conflict (id) do nothing;")
for s in siswa: L.append(f"insert into siswa(id,kelas_id,no,nis,nisn,nama,panggilan,jk,absen,catatan) values ({s['id']},{KELAS},{s['no']},{q(s['nis'])},{q(s['nisn'])},{q(s['nama'])},{q(s['panggilan'])},{q(s['jk'])},{j({'s':s['s'],'i':s['i'],'a':s['a']})},{q(s['catatan'])}) on conflict (id) do nothing;")
for t in tps: L.append(f"insert into tp(mapel_id,slot,lm,teks) values ({t['mapel_id']},{t['slot']},{q(t['lm'])},{q(t['teks'])}) on conflict do nothing;")
for n in nilai: L.append(f"insert into nilai(siswa_id,mapel_id,data) values ({n['siswa_id']},{n['mapel_id']},{j({'f':n['f'],'fa':n['fa'],'s':n['s'],'sas':n['sas']})}) on conflict (siswa_id,mapel_id) do nothing;")
L.append("commit;")
open(OUT,"w").write("\n".join(L))
