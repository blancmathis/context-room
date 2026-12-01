import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WEB_ASSETS } from '../src/web_app.mjs';

test('lot V #11: project-page and hub-doc-links are served by the WEB_ASSETS registry', () => {
  for (const name of ['project-page', 'hub-doc-links']) {
    assert.equal(WEB_ASSETS.get(`/assets/${name}.mjs`)?.file, `ui/${name}.mjs`);
  }
});

test('lot V #12: the Planet system and the unused Startup panels are gone from the app source', () => {
  const app = fs.readFileSync(new URL('../src/ui/app.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /renderPlanetSystem|selectPlanetFile|planetSystem|planet-file-open|\.planet\b|renderStartup(Context|Skills|Hooks)Panel/);
});
