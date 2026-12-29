import JSZip from "jszip";
import { buildDocx } from "@/lib/export/docx";

async function docxPart(html: string, name: string): Promise<Element> {
  const zip = await JSZip.loadAsync(await buildDocx(html, { title: "Doc" }));
  const xml = await zip.file(`word/${name}.xml`)!.async("string");
  return new DOMParser().parseFromString(xml, "text/xml").documentElement;
}

/** The body of the DOCX that `html` exports to. */
export const docxBody = async (html: string) =>
  (await docxPart(html, "document")).getElementsByTagName("w:body")[0];

/** Its list definitions. */
export const docxNumbering = (html: string) => docxPart(html, "numbering");

export const leftOf = (el: Element) =>
  el.getElementsByTagName("w:ind")[0]?.getAttribute("w:left") ?? null;

/** Each of the document's own paragraphs: its text and its indent in twips. */
export async function docxParagraphs(html: string) {
  return Array.from((await docxBody(html)).children)
    .filter((el) => el.tagName === "w:p")
    .map((el) => [el.textContent, leftOf(el)]);
}
