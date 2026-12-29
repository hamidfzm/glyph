import { expect, it } from "vitest";
import * as styles from "./contextMenuStyles";

it.each(Object.entries(styles))("%s takes every color from a token", (_name, classes) => {
  expect(classes).not.toMatch(/#[\da-f]{3,8}|rgba?\(/i);
});
