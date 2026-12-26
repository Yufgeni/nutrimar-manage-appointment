import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedBulletinImageUrl, MAX_BULLETIN_IMAGE_CHARS } from './imageUpload';
import { DEFAULT_CLINIC_SETTINGS, getServicesWithPrices } from '../data/clinicData';

test('isAllowedBulletinImageUrl allows safe image data URLs, local assets, https URLs, and empty string', () => {
  assert.equal(isAllowedBulletinImageUrl(''), true);
  assert.equal(
    isAllowedBulletinImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD='),
    true
  );
  assert.equal(
    isAllowedBulletinImageUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
    true
  );
  assert.equal(
    isAllowedBulletinImageUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='),
    true
  );
  assert.equal(
    isAllowedBulletinImageUrl('/src/assets/images/consultation_editorial_1798260153931.jpg'),
    true
  );
  assert.equal(isAllowedBulletinImageUrl('https://cdn.nutrimar.mx/boletin/hoy.jpg'), true);
});

test('isAllowedBulletinImageUrl rejects SVG, javascript URLs, http URLs, and oversized payloads', () => {
  assert.equal(isAllowedBulletinImageUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(isAllowedBulletinImageUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedBulletinImageUrl('http://insecure.example.com/a.jpg'), false);
  assert.equal(
    isAllowedBulletinImageUrl(`data:image/jpeg;base64,${'A'.repeat(MAX_BULLETIN_IMAGE_CHARS)}`),
    false
  );
});

test('getServicesWithPrices reflects edited clinic prices and falls back safely', () => {
  const customSettings = {
    ...DEFAULT_CLINIC_SETTINGS,
    servicePrices: {
      eval_inicial: 1200,
      seguimiento: 820,
      deportiva: 1350,
      metabolico: 0,
    },
  };

  const services = getServicesWithPrices(customSettings);
  const byId = Object.fromEntries(services.map((s) => [s.id, s.priceMxn]));
  assert.equal(byId.eval_inicial, 1200);
  assert.equal(byId.seguimiento, 820);
  assert.equal(byId.deportiva, 1350);
  assert.equal(byId.metabolico, 1050);
});
