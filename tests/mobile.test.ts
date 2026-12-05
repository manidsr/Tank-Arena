import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverSocket } from '../src/client/mobile';

test('browser and installed client use the game origin for online play', () => {
  assert.equal(serverSocket('http://45.94.214.40:8080'), 'ws://45.94.214.40:8080/ws');
  assert.equal(serverSocket('http://localhost:3000'), 'ws://localhost:3000/ws');
});
