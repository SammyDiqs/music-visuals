import assert from "node:assert/strict";
import test from "node:test";

import { decodeKey, displayTitle, encodeKey, playlistForKey } from "../src/index.js";

test("maps R2 keys into playlist folders", () => {
  assert.equal(
    playlistForKey("music/drenched in a neon dream/Beach House - Myth.mp3", "music"),
    "drenched in a neon dream",
  );
  assert.equal(playlistForKey("music/Loose Track.mp3", "music"), "Unsorted");
});

test("formats track titles consistently with the local generator", () => {
  assert.equal(displayTitle("music/how to walk/01_Dire_Strains_-_News.mp3"), "Dire Strains - News");
});

test("round trips unicode R2 keys through media URLs", () => {
  const key = "music/skipping through the skies/Björk - Jóga.m4a";
  assert.equal(decodeKey(encodeKey(key)), key);
});
