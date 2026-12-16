// Historical debuts through 7.3. Later promotions are recorded at sync time.
// Release history: https://senseos.gg/wiki/genshin-impact/characters/#release-order
// Aloy first appeared on PlayStation in 2.1: https://genshin.hoyoverse.com/en/news/detail/104025
// Miliastra Wonderland opened in Luna II: https://genshin.hoyoverse.com/en/news/detail/160456
// Luna I–VIII are stored as 6.0–6.7 so they sort between 5.8 and 7.0.
const releaseVersions = new Map<string, string>([
  ["10000021", "1.0"], // Amber
  ["10000014", "1.0"], // Barbara
  ["10000024", "1.0"], // Beidou
  ["10000032", "1.0"], // Bennett
  ["10000036", "1.0"], // Chongyun
  ["10000016", "1.0"], // Diluc
  ["10000031", "1.0"], // Fischl
  ["10000003", "1.0"], // Jean
  ["10000015", "1.0"], // Kaeya
  ["10000042", "1.0"], // Keqing
  ["10000029", "1.0"], // Klee
  ["10000006", "1.0"], // Lisa
  ["10000041", "1.0"], // Mona
  ["10000027", "1.0"], // Ningguang
  ["10000034", "1.0"], // Noelle
  ["10000035", "1.0"], // Qiqi
  ["10000020", "1.0"], // Razor
  ["10000043", "1.0"], // Sucrose
  ["10000134", "1.0"], // Traveler
  ["10000135", "1.0"], // Traveler
  ["10000005_ANEMO", "1.0"], // Traveler · Anemo
  ["10000007_ANEMO", "1.0"], // Traveler · Anemo
  ["10000005_GEO", "1.0"], // Traveler · Geo
  ["10000007_GEO", "1.0"], // Traveler · Geo
  ["10000005", "1.0"], // Traveler (Aether)
  ["10000007", "1.0"], // Traveler (Lumine)
  ["10000022", "1.0"], // Venti
  ["10000023", "1.0"], // Xiangling
  ["10000025", "1.0"], // Xingqiu

  ["10000039", "1.1"], // Diona
  ["10000033", "1.1"], // Tartaglia
  ["10000044", "1.1"], // Xinyan
  ["10000030", "1.1"], // Zhongli

  ["10000038", "1.2"], // Albedo
  ["10000037", "1.2"], // Ganyu

  ["10000046", "1.3"], // Hu Tao
  ["10000026", "1.3"], // Xiao

  ["10000045", "1.4"], // Rosaria

  ["10000051", "1.5"], // Eula
  ["10000048", "1.5"], // Yanfei

  ["10000047", "1.6"], // Kaedehara Kazuha

  ["10000002", "2.0"], // Kamisato Ayaka
  ["10000053", "2.0"], // Sayu
  ["10000005_ELECTRO", "2.0"], // Traveler · Electro
  ["10000007_ELECTRO", "2.0"], // Traveler · Electro
  ["10000049", "2.0"], // Yoimiya

  ["10000062", "2.1"], // Aloy
  ["10000056", "2.1"], // Kujou Sara
  ["10000052", "2.1"], // Raiden Shogun
  ["10000054", "2.1"], // Sangonomiya Kokomi

  ["10000050", "2.2"], // Thoma

  ["10000057", "2.3"], // Arataki Itto
  ["10000055", "2.3"], // Gorou

  ["10000063", "2.4"], // Shenhe
  ["10000064", "2.4"], // Yun Jin

  ["10000058", "2.5"], // Yae Miko

  ["10000066", "2.6"], // Kamisato Ayato

  ["10000065", "2.7"], // Kuki Shinobu
  ["10000060", "2.7"], // Yelan

  ["10000059", "2.8"], // Shikanoin Heizou

  ["10000067", "3.0"], // Collei
  ["10000068", "3.0"], // Dori
  ["10000069", "3.0"], // Tighnari
  ["10000005_DENDRO", "3.0"], // Traveler · Dendro
  ["10000007_DENDRO", "3.0"], // Traveler · Dendro

  ["10000072", "3.1"], // Candace
  ["10000071", "3.1"], // Cyno
  ["10000070", "3.1"], // Nilou

  ["10000074", "3.2"], // Layla
  ["10000073", "3.2"], // Nahida

  ["10000076", "3.3"], // Faruzan
  ["10000075", "3.3"], // Wanderer

  ["10000078", "3.4"], // Alhaitham
  ["10000077", "3.4"], // Yaoyao

  ["10000079", "3.5"], // Dehya
  ["10000080", "3.5"], // Mika

  ["10000082", "3.6"], // Baizhu
  ["10000081", "3.6"], // Kaveh

  ["10000061", "3.7"], // Kirara

  ["10000085", "4.0"], // Freminet
  ["10000083", "4.0"], // Lynette
  ["10000084", "4.0"], // Lyney
  ["10000005_HYDRO", "4.0"], // Traveler · Hydro
  ["10000007_HYDRO", "4.0"], // Traveler · Hydro

  ["10000087", "4.1"], // Neuvillette
  ["10000086", "4.1"], // Wriothesley

  ["10000088", "4.2"], // Charlotte
  ["10000089", "4.2"], // Furina

  ["10000090", "4.3"], // Chevreuse
  ["10000091", "4.3"], // Navia

  ["10000092", "4.4"], // Gaming
  ["10000093", "4.4"], // Xianyun

  ["10000094", "4.5"], // Chiori

  ["10000096", "4.6"], // Arlecchino

  ["10000098", "4.7"], // Clorinde
  ["10000097", "4.7"], // Sethos
  ["10000095", "4.7"], // Sigewinne

  ["10000099", "4.8"], // Emilie

  ["10000100", "5.0"], // Kachina
  ["10000101", "5.0"], // Kinich
  ["10000102", "5.0"], // Mualani

  ["10000103", "5.1"], // Xilonen

  ["10000104", "5.2"], // Chasca
  ["10000105", "5.2"], // Ororon

  ["10000107", "5.3"], // Citlali
  ["10000108", "5.3"], // Lan Yan
  ["10000106", "5.3"], // Mavuika
  ["10000005_PYRO", "5.3"], // Traveler · Pyro
  ["10000007_PYRO", "5.3"], // Traveler · Pyro

  ["10000109", "5.4"], // Yumemizuki Mizuki

  ["10000110", "5.5"], // Iansan
  ["10000111", "5.5"], // Varesa

  ["10000112", "5.6"], // Escoffier
  ["10000113", "5.6"], // Ifa

  ["10000115", "5.7"], // Dahlia
  ["10000114", "5.7"], // Skirk

  ["10000116", "5.8"], // Ineffa

  ["10000121", "6.0"], // Aino
  ["10000120", "6.0"], // Flins
  ["10000119", "6.0"], // Lauma

  ["10000117", "6.1"], // Manekin
  ["10000118", "6.1"], // Manekina
  ["10000122", "6.1"], // Nefer

  ["10000123", "6.2"], // Durin
  ["10000124", "6.2"], // Jahoda

  ["10000125", "6.3"], // Columbina
  ["10000127", "6.3"], // Illuga
  ["10000126", "6.3"], // Zibai

  ["10000128", "6.4"], // Varka

  ["10000130", "6.5"], // Linnea

  ["10000129", "6.6"], // Lohen
  ["10000131", "6.6"], // Nicole
  ["10000132", "6.6"], // Prune

  ["10000133", "6.7"], // Sandrone

  ["10000148", "7.0"], // Alyosha
  ["10000150", "7.0"], // Odette
  ["10000005_CRYO", "7.0"], // Traveler · Cryo
  ["10000007_CRYO", "7.0"], // Traveler · Cryo

  ["10000143", "7.1"], // Vesna
  ["10000140", "7.1"], // Vodyanitsa

  ["10000136", "7.2"], // Mitya
  ["10000137", "7.2"], // Valeriy

  // New IDs between Lunaris /data/7.2.0/charlist.json and /data/7.3.0/charlist.json.
  ["10000149", "7.3"], // Anastasya
  ["10000147", "7.3"], // Danica
]);

export function characterReleaseVersion(characterId: string, releaseState: string, firstLiveVersion?: string | null): string | null {
  if (releaseState !== "released") return null;
  return releaseVersions.get(characterId) ?? /^(\d+\.\d+)(?:\.0)?$/.exec(firstLiveVersion ?? "")?.[1] ?? null;
}

/** Only a stable catalog can establish a new debut. Keep historical IDs pinned. */
export function debutMetadata(characterId: string, liveVersion: string) {
  return releaseVersions.has(characterId) ? {} : { firstLiveVersion: liveVersion };
}
