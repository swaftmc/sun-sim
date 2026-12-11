import csv, json, math
C="ISR SSD USA DEU CUB ESP RUS BRA CHN GBR AUS TUR IND FRA JPN AGO ITA VNM UKR SAU NGA COD NER IDN ARG FSM ZAF MEX KEN LBY SDN KAZ PAK ETH".split()
# energy production, TWh: fossil production + low-carbon electricity (OWID energy-data, latest year with fossil data)
rows=[r for r in csv.DictReader(open('energy.csv')) if r['iso_code'] in C]
energy={}
f=lambda r,k: float(r[k]) if r.get(k) else 0.0
for c in C:
  rs=sorted([r for r in rows if r['iso_code']==c], key=lambda r:int(r['year']))
  best=None
  for r in rs:
    if int(r['year'])>2023: continue
    tot=f(r,'coal_production')+f(r,'gas_production')+f(r,'oil_production')+f(r,'nuclear_electricity')+f(r,'renewables_electricity')
    if tot>0: best=(int(r['year']),tot)
  energy[c]=best
# World Bank (read verbatim) and estimates (marked) — USD
wb={ # c: manuf, agri, mil, rd_pct, gdp
'ISR':(58954709497,7147903890,27102928006,6.34589,513393395492),'DEU':(864093661090,42390055271,68584873364,3.1539,4562207532490),
'CUB':(12020000000,2965000000,128609127,0.39213,107352000000),'ESP':(177349680275,42207320873,24837317038,1.49362,1619481980720),
'BRA':(290394278089,131973186081,21788291072,1.1938,2191131765685),'CHN':(4570224990168,1258739768137,296256209139,2.57729,18270356654533),
'GBR':(281323871481,22172948817,73609224258,2.67614,3420796653789),'AUS':(91394419093,44604854016,32387989798,1.85783,1734451264656),
'IND':(466070154073,618138836302,82262171563,0.64558,3500906030645),'FRA':(298556108972,45377924869,59541138239,2.17832,3056250648138),
'JPN':(854533133748,36190192815,48096463029,3.44125,4384854269962),'AGO':(7847840369,22172752173,1247846345,0.03229,106042349567),
'ITA':(358364212435,43085743505,35508165479,1.37935,2316882296366),'COD':(5759166402,7247952117,794244598,0.40638,69843655425),
'IDN':(255961883713,171799580956,11258797570,0.28068,1371166925750),'ARG':(107327116119,37972587012,4882352999,0.60111,649461687959),
'FSM':(2264200,103355300,None,None,442975600),'ETH':(6085809928,48624556256,1227084920,0.27437,135874093203),
}
B=1e9
est={ # World Bank API values read verbatim Dec 11 (latest non-null 2015-2023); None = no World Bank value
'USA':(2497131582000,223723739000,916014700000,3.44716,27811517000000),
'RUS':(265156290849.678,61785384603.5758,109203624738.379,0.93518,2046284838151.09),
'SAU':(193653600000,29949066666.6667,77765333333.3333,0.49487,1218584800000),
'MEX':(367228393413.781,69007595424.8271,11845743357.9566,0.26746,1794410347718.25),
'TUR':(222184595472.195,72923661286.0271,19233041584.1769,1.42224,1141242864657.45),
'VNM':(104602515525.578,51498412921.9171,7956802474.20345,0.41456,433805036898.465),
'NGA':(45195964341.9412,135095570584.218,3061714448.92702,0.28444,487387801877.803),
'PAK':(45946890612.0771,78874512938.1202,8626157588.37011,0.16399,336686348609.266),
'UKR':(15064359718.8458,13685750195.8779,65296673144.7559,0.32209,181221517868.744),
'ZAF':(49511027220.0194,9670175099.03934,3059543518.9839,0.61479,381440724491.232),
'KAZ':(32175404952.1555,10015392018.239,1164938125.45899,0.14449,261840101059.923),
'KEN':(8049060460.51216,23061311331.4392,1053795572.24243,0.80427,107500884685.013),
'LBY':(1884963625.14528,778971772.220517,1572965616.59158,None,44027664915.187),
'SDN':(None,12079476958.7162,369443039.163841,None,39898289820.7951),
'SSD':(424035514.122413,1242375561.84451,148535600.405234,None,11997800760.2242),
'NER':(1233445947.4776,7455877910.16614,331917310.325695,None,16949765463.9058),
}
data={}
allv=list(wb.values())+list(est.values())
import statistics
shareG=statistics.median(v[0]/v[4] for v in allv if v[0] and v[4])  # missing manufacturing: GDP x class median manufacturing share
minRD=min(v[3] for v in allv if v[3])  # no R&D reported: lowest reported R&D share in the class
print('shareG',shareG,'minRD',minRD)
for c in C:
  m,a,mil,rd,g = wb.get(c) or est[c]
  data[c]={'E':energy[c][1] if energy[c] else 0.01,'G':m or g*shareG,'F':a,'D':mil or 1e6,'T':(rd or 0.01)/100*g, 'src':'WB','eyear':energy[c][0] if energy[c] else None}
LO,HI=1,20
tok={c:{} for c in C}
for k in 'EGFTD':
  vals=[math.log10(max(data[c][k],1e-9)) for c in C]; lo,hi=min(vals),max(vals)
  for c in C: tok[c][k]=LO+(HI-LO)*(math.log10(max(data[c][k],1e-9))-lo)/(hi-lo)
mean={k:sum(tok[c][k] for c in C)/len(C) for k in 'EGFTD'}
final={c:{k:max(1,round(tok[c][k]+0.3*(mean[k]-tok[c][k]))) for k in 'EGFTD'} for c in C}
json.dump({'data':data,'tok':tok,'mean':mean,'final':final},open('real.json','w'),indent=1)
print('means',{k:round(v,1) for k,v in mean.items()})
for c in sorted(C,key=lambda c:-sum(final[c].values())): print(c,data[c]['src'],'E-year',data[c]['eyear'],final[c],sum(final[c].values()))
