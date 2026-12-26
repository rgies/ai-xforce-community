import type {PluginGlyph} from "@/lib/plugins";

/** Linien-Symbole der Plugin-Seiten. Plugins wählen nur aus `pluginGlyphs`; die übrigen nutzt das Portal selbst. */
const PATHS:Record<PluginGlyph|"plus"|"arrow"|"copy"|"check"|"search"|"lock"|"book"|"puzzle",string>={
  users:"M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.5 2.9-6 6.5-6s6.5 2.500 6.5 6M16 5a3.5 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 2.800 3.500 5.500",
  bot:"M8 8h8a4 4 0 0 1 4 4v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-3a4 4 0 0 1 4-4ZM12 8V4M9 13v1.500M15 13v1.500M2 13v2M22 13v2",
  phone:"M5 4h4l1.500 5L8 10.500a12 12 0 0 0 5.500 5.500L15 13.500l5 1.500v4a1.500 1.500 0 0 1-1.600 1.500C10.800 20 4 13.200 3.500 5.600A1.500 1.500 0 0 1 5 4Z",
  mail:"M5.500 5h13A2.500 2.500 0 0 1 21 7.500v9a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 16.500v-9A2.500 2.500 0 0 1 5.500 5ZM3.500 7l8.500 6.500L20.500 7",
  calendar:"M6 5h12a2.500 2.500 0 0 1 2.500 2.500V18a2.500 2.500 0 0 1-2.500 2.500H6A2.500 2.500 0 0 1 3.500 18V7.500A2.500 2.500 0 0 1 6 5ZM3.500 10h17M8 3v4M16 3v4",
  note:"M6 3h9l4 4v14H6ZM9 12h7M9 16h5M14.500 3v5H19",
  question:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.500 9.500a2.500 2.500 0 1 1 3.600 2.300c-.8.4-1.100.9-1.100 1.700M12 16.800v.1",
  flag:"M5 21V4h12l-2.500 4L17 12H5",
  plus:"M12 5v14M5 12h14",arrow:"M5 12h14M13 6l6 6-6 6",check:"M5 12.500l4.500 4.500L19 7.500",
  copy:"M10.500 8h7a2.500 2.500 0 0 1 2.500 2.500v7a2.500 2.500 0 0 1-2.500 2.500h-7A2.500 2.500 0 0 1 8 17.500v-7A2.500 2.500 0 0 1 10.500 8ZM16 8V6.500A2.500 2.500 0 0 0 13.500 4h-7A2.500 2.500 0 0 0 4 6.500v7A2.500 2.500 0 0 0 6.500 16H8",
  search:"M11 17.500a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13ZM16 16l4.500 4.500",
  lock:"M7.500 10.500h9A2.500 2.500 0 0 1 19 13v5a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 18v-5a2.500 2.500 0 0 1 2.500-2.500ZM8 10.500V8a4 4 0 0 1 8 0v2.500",
  book:"M5 4h10a4 4 0 0 1 4 4v12H8a3 3 0 0 1-3-3ZM5 17a3 3 0 0 1 3-3h11",
  puzzle:"M9 5a2 2 0 1 1 4 0v1.500h4.500V11H19a2 2 0 1 1 0 4h-1.500v4.500H13V18a2 2 0 1 0-4 0v1.500H4.500V15H6a2 2 0 1 0 0-4H4.500V6.500H9Z",
};
export function Glyph({name,size=18}:{name:keyof typeof PATHS;size?:number}){
  return <svg className="plugin-glyph" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]}/></svg>;
}
