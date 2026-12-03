import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(root, process.argv[2] || 'output/store-preparation');
const release = JSON.parse(await readFile(join(root, 'game/playable-v0.1/data/release.json'), 'utf8'));
const listing = JSON.parse(await readFile(new URL('./store-listing.json', import.meta.url), 'utf8'));
const choices = listing.ownerSelections;
if (!choices || !/^\d{4}-\d{2}-\d{2}$/.test(choices.confirmedAt)
    || !Array.isArray(choices.distributionCountries) || !choices.distributionCountries.length
    || choices.distributionCountries.some(code => !/^[A-Z]{2}$/.test(code))
    || !Array.isArray(choices.targetAgeGroups) || !choices.targetAgeGroups.length
    || choices.targetAgeGroups.some(group => !['13-15', '16-17', '18+'].includes(group))) {
  throw Error('Confirmed launch choices must be complete and valid');
}
for (const [locale, copy] of Object.entries(listing.locales)) {
  if (!/^[a-z]{2}-[A-Z]{2}$/.test(locale)) throw Error('Invalid locale');
  for (const [field, limit] of Object.entries({ title: 30, shortDescription: 80, fullDescription: 4000 })) {
    if (typeof copy[field] !== 'string' || !copy[field].trim() || copy[field].length > limit) throw Error(`${locale} ${field} exceeds its limit`);
  }
  const directory = join(output, 'listing', locale);
  await mkdir(directory, { recursive: true });
  for (const [field, value] of Object.entries(copy)) await writeFile(join(directory, `${field}.txt`), value + '\n');
}
await writeFile(join(output, 'metadata.json'), JSON.stringify({
  status: 'prepared-not-submitted', version: release.version, androidVersionCode: release.androidVersionCode,
  packageName: 'com.silkroadinn.game', developerDisplayName: release.developerName,
  supportEmail: release.supportEmail, gameplayLanguages: ['zh-CN'],
  privacyPolicyUrl: 'https://jinjinisjinjin.github.io/SilkRoadInn/privacy/',
  accountDeletionUrl: 'https://jinjinisjinjin.github.io/SilkRoadInn/account-deletion/',
  ads: false, inAppPurchases: false, accountOptional: true,
  ownerSelections: choices,
  categorySuggestion: 'GAME_PUZZLE',
  termsOfServiceUrlCandidate: 'https://jinjinisjinjin.github.io/SilkRoadInn/terms/',
  termsOfServiceStatus: 'draft-not-deployed',
  ownerDecisionsPending: ['Trader declaration after updated-address review', 'Final English title approval', 'Service terms approval'],
}, null, 2) + '\n');
console.log('Store text validated and exported. No Console data was submitted.');
