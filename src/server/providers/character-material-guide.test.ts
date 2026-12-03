import { describe, expect, it } from "vitest";
import { buildMaterialGuide, displayMaterialGuide, readGuideParts, type GuideCharacter } from "./character-material-guide";
import { normalizeLunarisMaterialList } from "./lunaris";

const subject: GuideCharacter = {characterId:"10000149",name:"Anastasya",version:"7.2.54",state:"prerelease",portraitUrl:null};
const detail = {info:{element:"Cryo",weapon:"WEAPON_BOW",rarity:"QUALITY_ORANGE"},icons:{forward:"UI_AvatarIcon_Anastasya"},
  ascension:{"202":7049900, exp:{"104001":2,"104003":418},elemental:{"104161":1,"104162":9,"104163":9,"104164":6},
    elitemonster:{"113093":46},speciality:{"101273":168},worldmonster:{"112149":18,"112150":30,"112151":36}},
  skills:{leveling:{books:{"104365":9,"104366":63,"104367":114},worldmonster:{"112149":18,"112150":66,"112151":93},weekly:{"113095":18},crown:{"104319":3}}}};
const parts = readGuideParts(detail,subject.characterId);
const list = normalizeLunarisMaterialList(Object.fromEntries([...parts.ascension,...parts.talents,...parts.common].map(({id})=>[id,{enName:"Material "+id,icon:"UI_ItemIcon_"+id,qualityType:"QUALITY_PURPLE"}])));
const names = new Map(list.map((m)=>[m.stableId,m]));

describe("published upgrade materials", () => {
  it("keeps beta totals, base grades, sections, artwork and provenance independent of personal goals", () => {
    const guide = buildMaterialGuide(subject,parts,names,false);
    expect(guide).toMatchObject({status:"preview",element:"Cryo",weapon:"Bow",rarity:5,artUrl:"https://api.lunaris.moe/data/assets/gachaimg/UI_Gacha_AvatarImg_Anastasya.webp",
      sourceUrl:"https://api.lunaris.moe/data/7.2.54/en/char/10000149.json"});
    const first=guide.ascension[0];
    expect(first).toEqual({id:"104161",name:"Material 104161",quantity:1,imageUrl:"https://api.lunaris.moe/data/assets/items/UI_ItemIcon_104161.webp",rarity:4});
    expect(guide.ascension.find(i=>i.id==="112149")?.quantity).toBe(18);
    expect(guide.talents.find(i=>i.id==="112149")?.quantity).toBe(18);
    expect(guide.talents.find(i=>i.id==="104319")?.quantity).toBe(3);
    expect(guide.common.map(i=>[i.id,i.quantity])).toEqual([["104001",2],["104003",418],["202",7049900]]);
    const released={...subject,state:"released" as const};
    expect(buildMaterialGuide(released,parts,names,true).status).toBe("verified");
    expect(buildMaterialGuide(released,parts,names,false).status).toBe("partial");
  });
  it("omits unresolved or invalid counts and does not guess missing costs", () => {
    const missingNames=new Map(names); missingNames.delete("113093");
    const guide=buildMaterialGuide(subject,parts,missingNames,false);
    expect(guide.status).toBe("partial");expect(guide.ascension.find(i=>i.id==="113093")).toBeUndefined();
    const invalid = readGuideParts({ascension:{elemental:{"123":-1,"124":3.5,"bad":9},worldmonster:{}}},subject.characterId);
    expect(buildMaterialGuide(subject,invalid,names,false)).toMatchObject({status:"unavailable",ascension:[],talents:[],common:[]});
  });
  it("retains the icon and quantity of a beta material awaiting an official name",()=>{
    const betaNames=new Map(names);
    betaNames.set("113095",{...names.get("113095")!,name:"???"});
    const guide=displayMaterialGuide(buildMaterialGuide(subject,parts,betaNames,false));
    expect(guide.talents.find(i=>i.id==="113095")).toMatchObject({name:"Unconfirmed material (113095)",quantity:18,imageUrl:expect.stringContaining("113095")});
    expect(guide.status).toBe("preview");expect(guide.note).toContain("not confirmed the name");
  });
  it("allows Traveler's published materials without a normal boss drop",()=>{
    const {elitemonster:_,...ascension}=detail.ascension;
    expect(_).toBeDefined();
    expect(readGuideParts({...detail,ascension},"10000005_CRYO").incomplete).toBe(false);
    expect(readGuideParts({...detail,ascension},subject.characterId).incomplete).toBe(true);
  });
});
