import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('firestore.rules includes default-deny safety net', () => {
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules covers every collection defined in firebase-blueprint.json', () => {
  const collectionPaths = Object.keys(blueprint.firestore);
  for (const path of collectionPaths) {
    const matchClause = `match ${path}`;
    assert.ok(rules.includes(matchClause), `Missing match block for ${path}`);
  }
});

test('firestore.rules restricts administration strictly to the single verified email configured in /appConfig/admin', () => {
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(
    rules,
    /get\(\/databases\/\$\(database\)\/documents\/appConfig\/admin\)\.data\.adminEmail\.lower\(\) == request\.auth\.token\.email\.lower\(\)/
  );
  assert.match(
    rules,
    /match \/appConfig\/\{configId\}[\s\S]*allow get: if isAdmin\(\) && configId == 'admin';[\s\S]*allow list: if false;[\s\S]*allow delete: if false;/
  );
  assert.ok(!rules.includes('match /admins/'), 'Multi-admin collection should not be allowed');
});

test('firestore.rules protects clinicSettings and bulletins writes to single admin only', () => {
  assert.match(rules, /match \/clinicSettings\/\{settingId\}[\s\S]*allow create: if isAdmin\(\)/);
  assert.match(rules, /match \/bulletins\/\{bulletinId\}[\s\S]*allow create: if isAdmin\(\)/);
  assert.match(rules, /data\.imageUrl\.matches\('\^data:image\/\(jpeg\|png\|webp\);base64,/);
});

test('firestore.rules prevents double-booking on slots via immutable updates and existsAfter', () => {
  assert.match(rules, /match \/slots\/\{slotId\}[\s\S]*allow update: if false;/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/slots\/\$\(incoming\(\)\.slotId\)\)/);
});

test('firestore.rules enforces strict key allowlists and terminal state locking', () => {
  assert.match(rules, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /existing\(\)\.status == 'scheduled'/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
});
