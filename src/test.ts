import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { fetchAndSaveTags } from './index';

// Simple mocking utility for axios.get
const originalGet = axios.get;
let mockGets: Array<(url: string, config?: any) => Promise<any> | undefined> = [];

axios.get = function (url: string, config?: any): Promise<any> {
  for (const mockGet of mockGets) {
    const res = mockGet(url, config);
    if (res !== undefined) {
      return res;
    }
  }
  return originalGet(url, config);
} as any;

function registerMock(mockFn: (url: string, config?: any) => Promise<any> | undefined) {
  mockGets.unshift(mockFn);
}

function clearMocks() {
  mockGets = [];
}

async function runTests() {
  const tagsPath = path.resolve(process.cwd(), 'tags.txt');

  console.log('--- Running Test Suite ---');

  // Test 1: Invalid repository format
  console.log('\n[Test 1] Testing invalid repository format...');
  try {
    await fetchAndSaveTags('invalid_format', 'some_token');
    console.error('FAIL: Should have thrown an error for invalid repository format.');
    process.exit(1);
  } catch (error: any) {
    if (error.message.includes('Invalid repository format')) {
      console.log('PASS: Correctly threw invalid repository format error.');
    } else {
      console.error('FAIL: Threw unexpected error:', error.message);
      process.exit(1);
    }
  }

  // Test 2: Missing GITHUB_TOKEN
  console.log('\n[Test 2] Testing missing GITHUB_TOKEN...');
  try {
    await fetchAndSaveTags('owner/repo', undefined);
    console.error('FAIL: Should have thrown an error for missing token.');
    process.exit(1);
  } catch (error: any) {
    if (error.message.includes('GITHUB_TOKEN is not set')) {
      console.log('PASS: Correctly threw missing GITHUB_TOKEN error.');
    } else {
      console.error('FAIL: Threw unexpected error:', error.message);
      process.exit(1);
    }
  }

  // Test 3: Happy path (Direct authentication succeeds)
  console.log('\n[Test 3] Testing Happy Path (Direct Authentication succeeds)...');
  clearMocks();
  if (fs.existsSync(tagsPath)) {
    fs.unlinkSync(tagsPath);
  }

  registerMock((url, config) => {
    if (url === 'https://ghcr.io/v2/myorg/myproject/tags/list') {
      // Direct request should have Authorization header with GITHUB_TOKEN
      if (config?.headers?.Authorization === 'Bearer valid_token') {
        return Promise.resolve({
          data: {
            name: 'myorg/myproject',
            tags: ['v1.0.0', 'v1.1.0', 'latest']
          }
        });
      }
    }
    return undefined;
  });

  try {
    const count = await fetchAndSaveTags('myorg/myproject', 'valid_token');
    if (count !== 3) {
      console.error(`FAIL: Expected 3 tags, got ${count}`);
      process.exit(1);
    }

    if (!fs.existsSync(tagsPath)) {
      console.error('FAIL: tags.txt was not created.');
      process.exit(1);
    }

    const content = fs.readFileSync(tagsPath, 'utf8');
    const expectedContent = 'v1.0.0\nv1.1.0\nlatest\n';
    if (content !== expectedContent) {
      console.error(`FAIL: tags.txt content mismatch.\nExpected:\n${expectedContent}\nGot:\n${content}`);
      process.exit(1);
    }

    console.log('PASS: Happy path direct authentication succeeded!');
  } catch (error: any) {
    console.error('FAIL: Direct auth path failed with error:', error.message);
    process.exit(1);
  }

  // Test 4: Direct auth fails, OCI Token exchange succeeds
  console.log('\n[Test 4] Testing Fallback Flow (Direct Auth fails, OCI Token Exchange succeeds)...');
  clearMocks();
  if (fs.existsSync(tagsPath)) {
    fs.unlinkSync(tagsPath);
  }

  registerMock((url, config) => {
    if (url === 'https://ghcr.io/v2/myorg/myproject/tags/list') {
      if (config?.headers?.Authorization === 'Bearer valid_token') {
        // Direct auth fails with 401
        const err: any = new Error('Unauthorized');
        err.response = { status: 401 };
        return Promise.reject(err);
      }
      if (config?.headers?.Authorization === 'Bearer exchange_token_123') {
        // Exchange token request succeeds
        return Promise.resolve({
          data: {
            name: 'myorg/myproject',
            tags: ['v2.0.0', 'v2.1.0']
          }
        });
      }
    }
    if (url === 'https://ghcr.io/token?service=ghcr.io&scope=repository:myorg/myproject:pull') {
      const credentials = Buffer.from(':valid_token').toString('base64');
      if (config?.headers?.Authorization === `Basic ${credentials}`) {
        return Promise.resolve({
          data: {
            token: 'exchange_token_123'
          }
        });
      }
    }
    return undefined;
  });

  try {
    const count = await fetchAndSaveTags('myorg/myproject', 'valid_token');
    if (count !== 2) {
      console.error(`FAIL: Expected 2 tags, got ${count}`);
      process.exit(1);
    }

    if (!fs.existsSync(tagsPath)) {
      console.error('FAIL: tags.txt was not created.');
      process.exit(1);
    }

    const content = fs.readFileSync(tagsPath, 'utf8');
    const expectedContent = 'v2.0.0\nv2.1.0\n';
    if (content !== expectedContent) {
      console.error(`FAIL: tags.txt content mismatch.\nExpected:\n${expectedContent}\nGot:\n${content}`);
      process.exit(1);
    }

    console.log('PASS: Fallback to OCI token exchange succeeded!');
  } catch (error: any) {
    console.error('FAIL: Fallback flow failed with error:', error.message);
    process.exit(1);
  }

  // Clean up
  if (fs.existsSync(tagsPath)) {
    fs.unlinkSync(tagsPath);
  }
  clearMocks();
  axios.get = originalGet;

  console.log('\n--- All Tests Passed Successfully! ---');
}

runTests().catch((err) => {
  console.error('Test run failed:', err);
  process.exit(1);
});
