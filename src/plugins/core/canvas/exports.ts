import type { DocumentViewExports } from "@/lib/plugins/types";
import { canvasPage } from "./exportDoc";
import { canvasBoard } from "./exportModel";

export const canvasExports: DocumentViewExports = { page: canvasPage, board: canvasBoard };
