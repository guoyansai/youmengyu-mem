/**
 * 活动栏标与商店标分开：侧边栏用单色简鱼，蓝色游梦鱼只留在 icon.png。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const svg = fs.readFileSync(path.join(root, 'media', 'icon.svg'), 'utf8');

function sha256(rel) {
  const buf = fs.readFileSync(path.join(root, rel));
  return createHash('sha256').update(buf).digest('hex');
}

test('侧边栏活动栏用单色简标，商店图标仍指向蓝色游梦鱼', () => {
  assert.equal(pkg.contributes.viewsContainers.activitybar[0].icon, 'media/icon.svg');
  assert.equal(pkg.icon, 'media/icon.png');
  assert.equal(
    sha256('media/icon.png'),
    '611fcbd48c35b04a7f8fcd86d373b0cc645eac7a9fe6f35dedc1bfbb82779a37'
  );
  assert.equal(
    sha256('media/icon-brand.svg'),
    '6b112bdf8bbb1b04782f12764b0649ed8b5662965459c7e63fc1a80e235e0042'
  );
});

test('活动栏标是 24 网格单色鱼，瞳孔是挖空而不是同色实心点', () => {
  assert.match(svg, /viewBox="0 0 24 24"/);
  assert.match(svg, /fill="currentColor"/);
  assert.match(svg, /fill-rule="nonzero"/);
  assert.match(svg, /A 1\.7 1\.7 0 1 0/);
  assert.doesNotMatch(svg, /gradient|stop-color|#[0-9a-fA-F]{3,8}|stroke=/);
  assert.doesNotMatch(svg, /M20\.6 11\.7/);
  const paths = svg.match(/<path\b/g) || [];
  assert.equal(paths.length, 1);
});
