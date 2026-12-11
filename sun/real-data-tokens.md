# Real-data starting tokens (Dec 11)

How it works: each stat comes from real data (2023 where available), is converted to tokens on a log scale (smallest country = 1, biggest = 20), then every country is moved 30% of the way toward the class average for that stat. Engine levels, Manpower, Land use and population are unchanged.

- **Energy**: fossil fuel production + nuclear and renewable electricity, TWh (Our World in Data energy dataset).
- **Manufactured goods**: manufacturing value added, US$ (World Bank).
- **Food**: agriculture, forestry and fishing value added, US$ (World Bank).
- **Technology**: R&D spending (% of GDP × GDP), US$ (World Bank).
- **Military**: military spending, US$ (World Bank, from SIPRI).

The World Bank site kept failing for 16 countries, so for those (marked *) most of the non-energy numbers are published 2023 estimates (World Bank and SIPRI reports) entered by hand; manufacturing for Pakistan, Niger, Mexico, Kenya and Kazakhstan and GDP for Mexico, Libya, Kenya and Kazakhstan are World Bank values.

Averages (tokens before the 30% pull): E 14.1, G 14.0, F 12.2, T 13.2, D 13.3

| Country | Energy TWh | Manufacturing $B | Agriculture $B | R&D $B | Military $B | Tokens E / G / F / T / D | Total |
|---|---|---|---|---|---|---|---|
| CHN | 34036 | 4570.2 | 1258.7 | 470.88 | 296.26 | 18 / 18 / 18 / 17 / 17 | 88 |
| USA* | 24989 | 2497.0 | 223.0 | 946.69 | 916.00 | 18 / 18 / 15 / 18 / 18 | 87 |
| IND | 5787 | 466.1 | 618.1 | 22.60 | 82.26 | 17 / 16 / 17 / 15 / 16 | 81 |
| RUS* | 15144 | 270.0 | 80.0 | 19.00 | 109.00 | 18 / 16 / 14 / 15 / 16 | 79 |
| DEU | 577 | 864.1 | 42.4 | 143.89 | 68.58 | 15 / 17 / 13 / 16 / 15 | 76 |
| JPN | 305 | 854.5 | 36.2 | 150.89 | 48.10 | 14 / 17 / 13 / 17 / 15 | 76 |
| IDN | 5479 | 256.0 | 171.8 | 3.85 | 11.26 | 17 / 16 / 15 / 14 / 14 | 76 |
| BRA | 3044 | 290.4 | 132.0 | 26.16 | 21.79 | 16 / 16 / 14 / 15 / 14 | 75 |
| GBR | 914 | 281.3 | 22.2 | 91.55 | 73.61 | 15 / 16 / 12 / 16 / 16 | 75 |
| AUS | 5046 | 91.4 | 44.6 | 32.22 | 32.39 | 17 / 15 / 13 / 15 / 15 | 75 |
| FRA | 478 | 298.6 | 45.4 | 66.57 | 59.54 | 14 / 16 / 13 / 16 / 15 | 74 |
| SAU* | 7329 | 160.0 | 24.0 | 4.91 | 75.80 | 17 / 15 / 12 / 14 / 16 | 74 |
| MEX* | 1697 | 367.2 | 70.0 | 4.84 | 11.80 | 16 / 16 / 14 / 14 / 14 | 74 |
| ITA | 195 | 358.4 | 43.1 | 31.96 | 35.51 | 14 / 16 / 13 / 15 / 15 | 73 |
| ESP | 201 | 177.3 | 42.2 | 24.19 | 24.84 | 14 / 15 / 13 / 15 / 15 | 72 |
| TUR* | 313 | 230.0 | 70.0 | 14.63 | 15.80 | 14 / 15 / 14 / 15 / 14 | 72 |
| ARG | 1072 | 107.3 | 38.0 | 3.90 | 4.88 | 15 / 15 / 13 / 14 / 13 | 70 |
| VNM* | 604 | 100.0 | 49.0 | 1.85 | 5.80 | 15 / 15 / 13 / 13 / 13 | 69 |
| ISR | 207 | 59.0 | 7.1 | 32.58 | 27.10 | 14 / 14 / 10 / 15 / 15 | 68 |
| NGA* | 1312 | 33.0 | 90.0 | 0.47 | 3.20 | 15 / 14 / 14 / 12 / 13 | 68 |
| PAK* | 447 | 45.9 | 82.0 | 0.54 | 8.50 | 14 / 14 / 14 / 12 / 13 | 67 |
| UKR* | 297 | 18.0 | 18.0 | 0.59 | 64.80 | 14 / 13 / 12 / 12 / 15 | 66 |
| ZAF* | 1573 | 50.0 | 10.0 | 2.36 | 2.80 | 16 / 14 / 11 / 13 / 12 | 66 |
| KAZ* | 1915 | 32.2 | 11.0 | 0.38 | 1.16 | 16 / 14 / 11 / 12 / 12 | 65 |
| AGO | 661 | 7.8 | 22.2 | 0.03 | 1.25 | 15 / 12 / 12 / 10 / 12 | 61 |
| ETH | 18 | 6.1 | 48.6 | 0.37 | 1.23 | 12 / 12 / 13 / 12 / 12 | 61 |
| KEN* | 11 | 8.0 | 22.0 | 0.74 | 1.05 | 11 / 12 / 12 / 12 / 11 | 58 |
| COD | 16 | 5.8 | 7.2 | 0.28 | 0.79 | 11 / 12 / 10 / 12 / 11 | 56 |
| LBY* | 822 | 2.0 | 1.5 | 0.02 | 3.00 | 15 / 11 / 8 / 10 / 12 | 56 |
| SDN* | 45 | 3.0 | 8.0 | 0.06 | 1.00 | 12 / 11 / 11 / 10 / 11 | 55 |
| CUB | 1 | 12.0 | 3.0 | 0.42 | 0.13 | 9 / 13 / 9 / 12 / 9 | 52 |
| SSD* | 85 | 0.1 | 1.0 | 0.00 | 0.11 | 13 / 8 / 8 / 8 / 9 | 46 |
| NER* | 0 | 1.2 | 7.5 | 0.01 | 0.39 | 6 / 11 / 10 / 8 / 10 | 45 |
| FSM | 0 | 0.0 | 0.1 | 0.00 | 0.00 | 5 / 5 / 4 / 5 / 5 | 24 |
