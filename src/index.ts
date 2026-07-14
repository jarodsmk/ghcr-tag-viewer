import axios from 'axios';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

// Load environment variables from .env file
dotenv.config();

export async function fetchAndSaveTags(repoArg: string, token: string | undefined): Promise<number> {
  // 1. Parse and validate repository name
  if (!repoArg) {
    throw new Error('Please provide a repository in the format {owner/repo}.');
  }

  const repoMatch = repoArg.trim().match(/^([^/]+)\/([^/]+)$/);
  if (!repoMatch) {
    throw new Error(`Invalid repository format "${repoArg}". Expected format is {owner/repo}.`);
  }

  const [, owner, repoName] = repoMatch;
  const repoLowercase = `${owner.toLowerCase()}/${repoName.toLowerCase()}`;

  // 2. Validate GITHUB_TOKEN
  if (!token || token === 'your_token_here') {
    throw new Error('GITHUB_TOKEN is not set in the .env file. Please update your .env file with a valid GitHub Personal Access Token.');
  }

  console.log(`Repository: ${repoLowercase}`);
  console.log('Fetching tags from ghcr.io...');

  const tagsListUrl = `https://ghcr.io/v2/${repoLowercase}/tags/list`;
  let tags: string[] = [];

  try {
    // Attempt 1: Direct authentication using the token in standard format as requested
    console.log('Attempting direct authentication with GITHUB_TOKEN...');
    const response = await axios.get(tagsListUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (response.data && Array.isArray(response.data.tags)) {
      tags = response.data.tags;
      console.log('Direct authentication succeeded!');
    } else {
      throw new Error('Response did not contain a valid tags array');
    }
  } catch (error: any) {
    console.log(`Direct authentication failed or tags not found. (Status: ${error.response?.status || 'unknown'})`);
    console.log('Falling back to OCI token exchange flow...');

    try {
      // Attempt 2: Standard OCI Docker token exchange
      const tokenUrl = `https://ghcr.io/token?service=ghcr.io&scope=repository:${repoLowercase}:pull`;
      const credentials = Buffer.from(`:${token}`).toString('base64');

      const tokenResponse = await axios.get(tokenUrl, {
        headers: {
          Authorization: `Basic ${credentials}`,
          Accept: 'application/json',
        },
      });

      const exchangeToken = tokenResponse.data?.token;
      if (!exchangeToken) {
        throw new Error('Failed to retrieve a token from the GHCR token service.');
      }

      console.log('Successfully acquired scoped bearer token. Fetching tags...');
      const response = await axios.get(tagsListUrl, {
        headers: {
          Authorization: `Bearer ${exchangeToken}`,
          Accept: 'application/json',
        },
      });

      if (response.data && Array.isArray(response.data.tags)) {
        tags = response.data.tags;
        console.log('OCI token exchange flow succeeded!');
      } else {
        throw new Error('Response did not contain a valid tags array');
      }
    } catch (fallbackError: any) {
      if (fallbackError.response) {
        throw new Error(`Failed to fetch tags from GHCR. Status code: ${fallbackError.response.status}. Response: ${JSON.stringify(fallbackError.response.data)}`);
      } else {
        throw new Error(`Failed to fetch tags from GHCR. ${fallbackError.message || fallbackError}`);
      }
    }
  }

  // 3. Save the tags in tags.txt in root folder
  const dumpPath = path.resolve(process.cwd(), 'tags.txt');
  const content = tags.join('\n') + (tags.length > 0 ? '\n' : '');
  fs.writeFileSync(dumpPath, content, 'utf8');

  console.log(`\nSuccess! Successfully retrieved ${tags.length} tag(s).`);
  console.log(`Tags saved to: ${dumpPath}`);

  return tags.length;
}

export async function main() {
  const repoArg = process.argv[2];
  const token = process.env.GITHUB_TOKEN;

  try {
    await fetchAndSaveTags(repoArg, token);
  } catch (error: any) {
    console.error(`\nError: ${error.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Unhandled error:', err);
    process.exit(1);
  });
}
