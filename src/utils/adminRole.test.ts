import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEmail, resolveUserRoleFromConfig } from './adminRole';

test('resolveUserRoleFromConfig grants admin exclusively to the single database-configured email', () => {
  const dbAdminEmail = 'nutriologa@nutrimar.mx';

  assert.equal(resolveUserRoleFromConfig('nutriologa@nutrimar.mx', dbAdminEmail), 'admin');
  assert.equal(resolveUserRoleFromConfig('  NUTRIOLOGA@NutriMar.MX ', dbAdminEmail), 'admin');
  assert.equal(resolveUserRoleFromConfig('paciente@gmail.com', dbAdminEmail), 'patient');
  assert.equal(resolveUserRoleFromConfig('fernoxxo@gmail.com', dbAdminEmail), 'patient');
});

test('resolveUserRoleFromConfig fails closed to patient when configured admin email is missing', () => {
  assert.equal(resolveUserRoleFromConfig('fernoxxo@gmail.com', null), 'patient');
  assert.equal(resolveUserRoleFromConfig('fernoxxo@gmail.com', ''), 'patient');
  assert.equal(resolveUserRoleFromConfig('', 'admin@nutrimar.mx'), 'patient');
});

test('changing the database admin email immediately transfers sole admin privileges', () => {
  assert.equal(resolveUserRoleFromConfig('viejo@nutrimar.mx', 'viejo@nutrimar.mx'), 'admin');
  assert.equal(resolveUserRoleFromConfig('nuevo@nutrimar.mx', 'viejo@nutrimar.mx'), 'patient');

  // After adminEmail is updated in /appConfig/admin:
  assert.equal(resolveUserRoleFromConfig('viejo@nutrimar.mx', 'nuevo@nutrimar.mx'), 'patient');
  assert.equal(resolveUserRoleFromConfig('nuevo@nutrimar.mx', 'nuevo@nutrimar.mx'), 'admin');
  assert.equal(normalizeEmail('  Nuevo@NutriMar.mx '), 'nuevo@nutrimar.mx');
});
