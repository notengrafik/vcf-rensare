'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const html = fs.readFileSync(path.join(__dirname, 'vcf-rensare.html'), 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) { console.error('Ingen <script>-tagg hittades i vcf-rensare.html'); process.exit(1); }
const corePath = path.join(os.tmpdir(), 'vcf-core-under-test.js');
fs.writeFileSync(corePath, scriptMatch[1]);
require(corePath);
const V = globalThis.VCFCleaner;
V.setLang('sv');

let passed = 0, failed = 0;
function ok(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

console.log('== Parser ==');
const vcf1 = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Anna Andersson',
  'N:Andersson;Anna;;;',
  'TEL;TYPE=CELL:+46 70 123 45 67',
  'TEL;TYPE=HOME:08-555 12 34',
  'EMAIL;TYPE=INTERNET:Anna@Example.se',
  'ORG:Acme AB;Utveckling',
  'NOTE:Första raden',
  '  fortsätter här',
  'ADR;TYPE=HOME:;;Storgatan 1;Borås;;411 00;Sverige',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:2.1',
  'FN:Bertil Bertilsson',
  'TEL;CELL;VOICE:0701112233',
  'EMAIL;INTERNET:bertil@example.se',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Cecilia',
  'END:VCARD'
].join('\r\n');
const cards1 = V.parseVCF(vcf1);
eq('antal kort', cards1.length, 3);
ok('vikta rader slås ihop (NOTE)', V.getValues(cards1[0], 'NOTE')[0].indexOf('Första raden fortsätter här') !== -1, V.getValues(cards1[0], 'NOTE')[0]);
eq('FN', V.contactName(cards1[0]), 'Anna Andersson');
eq('telefonantal', V.contactPhones(cards1[0]).length, 2);
eq('epost liten bokstav', V.contactEmails(cards1[0]), ['anna@example.se']);
eq('org', V.contactOrg(cards1[0]), 'Acme AB, Utveckling');
eq('version 2.1', V.contactVersion(cards1[1]), '2.1');
eq('namn utan mellanslag', V.contactName(cards1[2]), 'Cecilia');

console.log('== Parser: quoted-printable + encoding ==');
const vcfQP = [
  'BEGIN:VCARD',
  'VERSION:2.1',
  'N;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Andersson;Ann=C3=A9;;;',
  'FN;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Ann=C3=A9 Andersson',
  'TEL;CELL:0701234567',
  'END:VCARD'
].join('\r\n');
const qp = V.parseVCF(vcfQP);
eq('QP-avkodad FN', V.contactName(qp[0]), 'Ann\u00e9 Andersson');

console.log('== Parser: QP med mjuka radbrytningar ==');
const vcfQPFold = [
  'BEGIN:VCARD',
  'VERSION:2.1',
  'FN;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Ann=C3=A9 Andersson med ett l=C3=A5ngt namn so=',
  'm ska vikas korrekt h=C3=A4r',
  'END:VCARD'
].join('\r\n');
const qpFold = V.parseVCF(vcfQPFold);
eq('QP mjukt bruten rad', V.contactName(qpFold[0]), 'Ann\u00e9 Andersson med ett långt namn som ska vikas korrekt här');

console.log('== Parser: grupp-prefix (item1.TEL) ==');
const vcfGroup = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:David Davidsson',
  'item1.TEL;TYPE=CELL:0739998888',
  'item1.EMAIL:david@example.se',
  'END:VCARD'
].join('\r\n');
const gc = V.parseVCF(vcfGroup);
eq('grupp-prefix telefon', V.contactPhones(gc[0]), ['0739998888']);
eq('grupp-prefix epost', V.contactEmails(gc[0]), ['david@example.se']);

console.log('== Normalisering ==');
eq('telefon normalisering', V.normPhone('+46 70-123 45 67'), '46701234567');
const swedishContext = V.buildPhoneMatchContext(['+46 70 123 45 67']);
eq('telefon fullständigt nummer', V.phoneKey('+46701234567'), JSON.stringify(['+46701234567', '']));
eq('telefon samma key olika format', V.phoneKey('+46 70 123 45 67', swedishContext), V.phoneKey('0701234567', swedishContext));
eq('telefon samma key 0046', V.phoneKey('0046701234567', swedishContext), V.phoneKey('0701234567', swedishContext));
ok('extra digit before former last-nine suffix no longer ignored',
  V.phoneKey('00461701234567', swedishContext) !== V.phoneKey('0701234567', swedishContext));
ok('utan internationell källa gissas inte landskod', V.phoneKey('0701234567') !== V.phoneKey('+46701234567'));
eq('namn utan diakriter', V.normName('Åsa Öberg Éliz'), 'asa oberg eliz');
eq('kort nummer ger ingen key', V.phoneKey('123'), '');

console.log('== Dubblettmatchning ==');
const mk = (fn, tels, emails, org) => V.parseVCF([
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:' + fn,
  tels.map(t => 'TEL;TYPE=CELL:' + t).join('\r\n'),
  emails.map(e => 'EMAIL:' + e).join('\r\n'),
  org ? 'ORG:' + org : '',
  'END:VCARD'
].filter(Boolean).join('\r\n'))[0];

const a = mk('Anna Andersson', ['0701234567'], ['anna@example.se'], 'Acme');
const a2 = mk('Anna A Andersson', ['+46 70 123 45 67'], ['Anna@Example.SE'], 'Acme');
const b = mk('Bertil Bertilsson', ['0701112233'], ['bertil@example.se']);
const c = mk('Cecilia Carlsson', ['0739999999'], ['cecilia@example.se']);

let s = V.pairScore(V.contactKey(a), V.contactKey(a2));
ok('samma person: hög score', s.score >= 5, 'score=' + s.score);
ok('samma person: orsaker nämner e-post', s.reasons.some(r => r.indexOf('e-post') !== -1));
s = V.pairScore(V.contactKey(a), V.contactKey(b));
ok('olika personer: låg score', s.score < 3, 'score=' + s.score);
s = V.pairScore(V.contactKey(a), V.contactKey(c));
ok('olika personer utan överlapp: noll', s.score === 0, 'score=' + s.score);

console.log('== Configurable duplicate scoring ==');
const scoreOf = (left, right, config) => V.pairScore(V.contactKey(left), V.contactKey(right), config);
const defaultConfig = V.resolveDuplicateConfig();
eq('default configuration used without external file', V.duplicateConfig, defaultConfig);
eq('malformed scalar configuration falls back', V.resolveDuplicateConfig(0), defaultConfig);
eq('malformed scalar section falls back', V.resolveDuplicateConfig({scores:0}), defaultConfig);
const exactName = mk('Paul Maximilian Maier', [], []);
const exactName2 = mk('Paul Maximilian Maier', [], []);
eq('exact name alone reaches duplicate threshold', scoreOf(exactName, exactName2).score, 3);
eq('name-only group is low confidence', V.findDuplicateGroups([exactName, exactName2])[0].confidence, 'low');
const orgA = mk('Paul Maximilian Maier', [], [], 'Muster Maschinenbau GmbH');
const orgB = mk('Paul Maximilian Meier', [], [], 'Muster Maschinenbau GmbH');
const orgC = mk('Paul Maximilian Meier', [], [], 'Muster Maschinenbau GMB');
eq('similar name plus exact organization reaches medium confidence', scoreOf(orgA, orgB).score, 3.5);
eq('similar name plus similar organization reaches threshold', scoreOf(orgA, orgC).score, 3);
ok('similar organization reason is explicit', scoreOf(orgA, orgC).reasons.includes(V.t('reason_org_similar')));
eq('same name and exact organization do not stack similar tiers', scoreOf(orgA, mk('Paul Maximilian Maier', [], [], 'Muster Maschinenbau GmbH')).score, 4.5);
eq('surname and initial is a separate weaker tier', scoreOf(mk('Paul Maier', [], []), mk('Peter Maier', [], [])).score, 1.5);
eq('normalized organization alone is not enough', scoreOf(mk('Claire Muller', [], [], 'Muster Maschinenbau GmbH'), orgA).score, 1.5);
eq('short nameless phone is not a matching name', scoreOf(mk('', ['112'], []), mk('', ['112'], [])).score, 0);
eq('email fallback is not double counted as a name', scoreOf(mk('', [], ['a@example.org']), mk('', [], ['a@example.org'])).score, 3);
const configOverride = V.resolveDuplicateConfig({
  scores: { nameExact: 1, emailExact: 0, organizationExact: -1, phoneExact: '9', nameSimilar: Infinity },
  thresholds: { duplicate: 2, medium: 4, high: 6 },
  similarity: { name: 0.99, organization: 2 }
});
eq('partial and invalid scores fall back individually; zero disables score',
  configOverride.scores, {...defaultConfig.scores, nameExact:1, emailExact:0});
eq('similarity validated independently', configOverride.similarity, {name:0.99, organization:0.87});
eq('valid custom thresholds are used', configOverride.thresholds, {duplicate:2, medium:4, high:6});
eq('invalid threshold ordering falls back', V.resolveDuplicateConfig({thresholds:{duplicate:9}}).thresholds, defaultConfig.thresholds);
eq('nonpositive threshold falls back', V.resolveDuplicateConfig({thresholds:{duplicate:0}}).thresholds, defaultConfig.thresholds);
eq('custom threshold and score prevent name-only suggestion', V.findDuplicateGroups([exactName, exactName2], configOverride).length, 0);
eq('custom similarity changes name score', scoreOf(orgA, orgB, configOverride).score, 1.5);
const strongA = mk('Paul Maier', [], ['paul@example.org']);
const strongB = mk('Paul Maier', [], ['paul@example.org']);
const weakC = mk('Paul Maier', [], ['different@example.org']);
ok('strong group with shared email and same name is eligible', V.canAutoMergeGroup(V.findDuplicateGroups([strongA, strongB])[0]));
const bridged = V.findDuplicateGroups([strongA, strongB, weakC])[0];
eq('strongest pair still determines high confidence', bridged.confidence, 'high');
ok('weak name-only bridge prevents automatic merging', !V.canAutoMergeGroup(bridged));
const nameOnlyHigh = V.resolveDuplicateConfig({scores:{nameExact:10}});
ok('even high-scoring name alone is not automatic', !V.canAutoMergeGroup(V.findDuplicateGroups([strongA, weakC], nameOnlyHigh)[0]));

console.log('== Dubblettgrupper ==');
const contacts = [a, a2, b, c];
const groups = V.findDuplicateGroups(contacts);
eq('en dubblettgrupp', groups.length, 1);
eq('gruppen innehåller båda', groups[0].contacts.length, 2);
eq('konfidens hög', groups[0].confidence, 'high');

console.log('== Sammanslagning ==');
const m = V.mergeContacts([a, a2]);
const mPhones = V.contactPhones(m);
const mEmails = V.contactEmails(m);
eq('nationellt och internationellt nummer konsolideras', mPhones, ['+46 70 123 45 67']);
eq('epost dedup', mEmails.length, 1);
eq('epost normaliserad', mEmails[0], 'anna@example.se');
eq('primärt namn behålls', V.contactName(m), 'Anna Andersson');
eq('N syntetiseras från FN', V.getValues(m, 'N')[0], 'Andersson;Anna;;;');
ok('inget dubblett-TEL', m.props.filter(p => p.name === 'TEL').length === 1);
ok('ORG inte duplicerad', m.props.filter(p => p.name === 'ORG').length === 1);

const cardsWithN = V.parseVCF([
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Erik Eriksson', 'N:Eriksson;Erik;;;', 'TEL:0701111111', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Erik Eriksson', 'TEL:0702222222', 'EMAIL:erik@example.se', 'END:VCARD'
].join('\r\n'));
const mN = V.mergeContacts(cardsWithN);
eq('befintligt N behålls vid merge', V.getValues(mN, 'N')[0], 'Eriksson;Erik;;;');
eq('merge behåller nya fält från båda', V.contactEmails(mN), ['erik@example.se']);
eq('merge behåller båda telefoner', V.contactPhones(mN).length, 2);

console.log('== Källfiler / source files ==');
const sourceA = V.parseVCF(vcf1, 'phone <old>.vcf');
const sourceB = V.parseVCF(vcf1, 'cloud.vcf');
eq('varje inläst kort har rätt källfil', sourceA.map(c => c.sourceFiles),
  [['phone <old>.vcf'], ['phone <old>.vcf'], ['phone <old>.vcf']]);
eq('utan filnamn är källan okänd', cards1[0].sourceFiles, []);
const sourceMerged = V.mergeContacts([sourceA[0], sourceB[0], sourceA[1]]);
eq('merge behåller unika källfiler', sourceMerged.sourceFiles, ['phone <old>.vcf', 'cloud.vcf']);
eq('merge ändrar inte ursprunglig källfil', sourceA[0].sourceFiles, ['phone <old>.vcf']);
eq('källfiler behålls vid ytterligare merge',
  V.mergeContacts([sourceMerged, V.parseVCF(vcf1, 'backup.vcf')[0]]).sourceFiles,
  ['phone <old>.vcf', 'cloud.vcf', 'backup.vcf']);
eq('källfil skrivs inte till VCF', V.serializeVCF(sourceA), V.serializeVCF(cards1));
eq('källfil skrivs inte till CSV', V.serializeCSV(sourceA), V.serializeCSV(cards1));

console.log('== Interactive merge ==');
const interactiveA = V.parseVCF([
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Old Name', 'N:Name;Old;;;',
  'UID:old-id', 'REV:20200101T000000Z', 'PRODID:old-app',
  'TEL;TYPE=HOME:111111111', 'EMAIL;TYPE=WORK:old@example.org',
  'item1.TEL;TYPE=CELL:222222222', 'item1.X-ABLabel:Private',
  'PHOTO;ENCODING=b;TYPE=JPEG:YWJj', 'NOTE:Case Matters', 'X-CUSTOM:shared',
  'END:VCARD'
].join('\r\n'), 'old.vcf')[0];
const interactiveB = V.parseVCF([
  'BEGIN:VCARD', 'VERSION:4.0', 'FN:Correct Name', 'N:Name;Correct;;;',
  'UID:new-id', 'TEL;TYPE=WORK:333333333', 'EMAIL;TYPE=WORK:new@example.org',
  'ADR;TYPE=HOME:;;New Street;City;;12345;Country',
  'item1.TEL;TYPE=CELL:444444444', 'item1.X-ABLabel:Work',
  'PHOTO;ENCODING=b;TYPE=JPEG:ZGVm', 'NOTE:case matters', 'X-CUSTOM:shared',
  'END:VCARD'
].join('\r\n'), 'current.vcf')[0];
const snapshot = JSON.stringify([interactiveA, interactiveB]);
const draft = V.createMergeDraft([interactiveA, interactiveB]);
const field = (card, name, value) => draft[card].props.find(p => p.name === name && (value === undefined || p.value === value));
let preview = V.resolveInteractiveMerge(draft);
eq('primary FN shown initially', V.getValues(preview.contact, 'FN'), ['Old Name']);
eq('primary N shown initially', V.getValues(preview.contact, 'N'), ['Name;Old;;;']);
eq('alternate names explicitly marked', preview.statuses[1][draft[1].props.indexOf(field(1, 'FN'))], 'merge_excluded');
eq('exact duplicate custom field deduplicated', V.getValues(preview.contact, 'X-CUSTOM'), ['shared']);
eq('distinct binary values kept', V.getValues(preview.contact, 'PHOTO'), ['YWJj', 'ZGVm']);
eq('distinct case-sensitive values kept', V.getValues(preview.contact, 'NOTE'), ['Case Matters', 'case matters']);
eq('primary UID selected', V.getValues(preview.contact, 'UID'), ['old-id']);
ok('alternate UID is unchecked from the outset', !field(1, 'UID').included);
eq('alternate UID is explicitly omitted', preview.statuses[1][draft[1].props.indexOf(field(1, 'UID'))], 'merge_excluded');
eq('metadata omission visible', preview.statuses[0][draft[0].props.indexOf(field(0, 'REV'))], 'merge_export_skip');
V.setMergeFieldIncluded(draft, 0, draft[0].props.indexOf(field(0, 'FN')), false);
V.setMergeFieldIncluded(draft, 0, draft[0].props.indexOf(field(0, 'N')), false);
V.setMergeFieldIncluded(draft, 1, draft[1].props.indexOf(field(1, 'UID')), true);
field(0, 'TEL', '111111111').included = false;
field(0, 'EMAIL').included = false;
field(1, 'ADR').value = ';;Corrected Street;City;;12345;Country';
field(1, 'FN').value = 'Corrected Name';
field(1, 'N').value = 'Name;Corrected;;;';
preview = V.resolveInteractiveMerge(draft);
eq('unchecked primary FN falls back to edited secondary', V.getValues(preview.contact, 'FN'), ['Corrected Name']);
eq('unchecked primary N falls back to edited secondary', V.getValues(preview.contact, 'N'), ['Name;Corrected;;;']);
eq('selecting secondary UID replaces primary', V.getValues(preview.contact, 'UID'), ['new-id']);
ok('selecting secondary UID unchecks primary', !field(0, 'UID').included);
eq('outdated phone omitted', V.contactPhones(preview.contact), ['222222222', '333333333', '444444444']);
eq('outdated email omitted', V.contactEmails(preview.contact), ['new@example.org']);
eq('corrected ADR preserved', V.getValues(preview.contact, 'ADR'), [';;Corrected Street;City;;12345;Country']);
eq('edited address retains params', V.getProps(preview.contact, 'ADR')[0].params, {TYPE: ['HOME']});
const grouped = V.getProps(preview.contact, 'TEL').filter(p => p.group);
ok('colliding group IDs remapped', grouped[0].group !== grouped[1].group);
eq('group labels remain associated with the right phones', grouped.map(p =>
  V.getProps(preview.contact, 'X-ABLABEL').find(label => label.group === p.group).value), ['Private', 'Work']);
eq('source files retained', preview.contact.sourceFiles, ['old.vcf', 'current.vcf']);
eq('source cards unaffected by editing or resolving drafts', JSON.stringify([interactiveA, interactiveB]), snapshot);
const interactiveExport = V.serializeVCF([preview.contact]);
ok('no source filenames in exported VCF', !interactiveExport.includes('old.vcf') && !interactiveExport.includes('current.vcf'));
eq('roundtrip preserves edited name', V.contactName(V.parseVCF(interactiveExport)[0]), 'Corrected Name');
eq('roundtrip preserves distinct binary fields', V.getValues(V.parseVCF(interactiveExport)[0], 'PHOTO'), ['YWJj', 'ZGVm']);
eq('roundtrip keeps groups separate', V.getProps(V.parseVCF(interactiveExport)[0], 'X-ABLABEL').map(p => p.group), grouped.map(p => p.group));
field(1, 'FN').value = '   ';
preview = V.resolveInteractiveMerge(draft);
eq('missing FN generated from structured name', V.getValues(preview.contact, 'FN'), ['Corrected Name']);
ok('generated FN explicitly marked', preview.entries.find(e => e.prop.name === 'FN').cardIndex === null);
field(1, 'FN').value = 'Given Family; Test';
field(1, 'N').value = ';;;;';
preview = V.resolveInteractiveMerge(draft);
eq('missing N generated with escaped separators', V.getValues(preview.contact, 'N'), ['Family\\; Test;Given;;;']);
field(1, 'FN').included = false;
ok('merge prevented with no valid name', !V.resolveInteractiveMerge(draft).valid);
const noNames = V.createMergeDraft([V.parseVCF('BEGIN:VCARD\r\nTEL:123456789\r\nEND:VCARD')[0], interactiveA]);
ok('missing FN and N can be entered', noNames[0].props.some(p => p.name === 'FN') && noNames[0].props.some(p => p.name === 'N'));
const newNameIndex = noNames[0].props.findIndex(p => p.name === 'FN');
noNames[0].props[newNameIndex].value = 'New contact';
V.synchronizeMergeSelection(noNames, 0, newNameIndex);
eq('newly entered name selected', V.contactName(V.resolveInteractiveMerge(noNames).contact), 'New contact');

console.log('== Aligned comparison and linked choices ==');
const compareCard = fields => V.parseVCF(['BEGIN:VCARD', 'VERSION:3.0', ...fields, 'END:VCARD'].join('\r\n'))[0];
const alignedA = compareCard(['FN:Old Name', 'FN:Old Name', 'FN:Old Name', 'N:Name;Old;;;',
  'TEL;TYPE=HOME:111111111', 'TEL;TYPE=CELL:222222222', 'EMAIL:a@example.org',
  'item1.TEL:555555555', 'item1.X-ABLABEL:Private', 'NOTE:Same note']);
const alignedB = compareCard(['FN:New Name', 'N:Name;New;;;', 'TEL;TYPE=CELL:222222222',
  'TEL;TYPE=WORK:111111111', 'item7.TEL:555555555', 'item7.X-ABLABEL:Private', 'NOTE:Same note']);
const alignedC = compareCard(['FN:New Name', 'N:Name;New;;;', 'TEL;TYPE=CELL:222222222',
  'item1.TEL:555555555', 'item1.X-ABLABEL:Work', 'NOTE:Same note']);
const aligned = V.createMergeDraft([alignedA, alignedB, alignedC]);
const index = (i, name, value) => aligned[i].props.findIndex(p => p.name === name && p.value === value);
const chosen = (i, name, value) => aligned[i].props[index(i, name, value)].included;
eq('majority counts cards, not repeated properties in one card', V.getValues(V.resolveInteractiveMerge(aligned).contact, 'FN'), ['New Name']);
eq('majority also selects structured name', V.getValues(V.resolveInteractiveMerge(aligned).contact, 'N'), ['Name;New;;;']);
ok('both identical majority names checked; old name greyed out', !chosen(0, 'FN', 'Old Name') && chosen(1, 'FN', 'New Name') && chosen(2, 'FN', 'New Name'));
const sameNameStatus = V.resolveInteractiveMerge(aligned).statuses[2][index(2, 'FN', 'New Name')];
eq('checked identical name counts as retained information', sameNameStatus, 'merge_duplicate');
eq('quick merge retains primary-name policy', V.getValues(V.mergeContacts([alignedA, alignedB, alignedC]), 'FN'), ['Old Name']);
const rows = V.buildMergeRows(aligned);
ok('row includes differing and matching names together', rows.some(r => r.name === 'N' && r.indices.every(i => i !== null)));
const cellRow = rows.find(r => r.name === 'TEL' && r.indices[0] === index(0, 'TEL', '222222222'));
eq('common phone aligned despite input order', cellRow.indices, [0,1,2].map(i => index(i, 'TEL', '222222222')));
eq('same phone with different TYPE aligned for comparison',
  rows.find(r => r.name === 'TEL' && r.indices[0] === index(0, 'TEL', '111111111')).indices.slice(0, 2),
  [index(0, 'TEL', '111111111'), index(1, 'TEL', '111111111')]);
ok('every visible property appears once',
  aligned.every((c, i) => rows.filter(r => r.indices[i] !== null).length === c.props.filter(p => !['VERSION','REV','PRODID'].includes(p.name)).length));
V.setMergeFieldIncluded(aligned, 1, index(1, 'TEL', '222222222'), false);
ok('identical phone deselection linked in all cards', [0,1,2].every(i => !chosen(i, 'TEL', '222222222')));
V.setMergeFieldIncluded(aligned, 2, index(2, 'TEL', '222222222'), true);
ok('identical phone reselection linked in all cards', [0,1,2].every(i => chosen(i, 'TEL', '222222222')));
V.setMergeFieldIncluded(aligned, 0, index(0, 'TEL', '111111111'), false);
ok('different TYPE labels remain independently selectable', chosen(1, 'TEL', '111111111'));
V.setMergeFieldIncluded(aligned, 0, index(0, 'TEL', '555555555'), false);
ok('identical groups link regardless of local group identifier', !chosen(1, 'TEL', '555555555'));
ok('different custom group label remains independent', chosen(2, 'TEL', '555555555'));
V.setMergeFieldIncluded(aligned, 1, index(1, 'FN', 'New Name'), false);
ok('rejected name deselected in every copy; next candidate selected', !chosen(1, 'FN', 'New Name') && !chosen(2, 'FN', 'New Name') && chosen(0, 'FN', 'Old Name'));
V.setMergeFieldIncluded(aligned, 2, index(2, 'FN', 'New Name'), true);
ok('choosing alternate name replaces previous selection', !chosen(0, 'FN', 'Old Name') && chosen(1, 'FN', 'New Name') && chosen(2, 'FN', 'New Name'));
const editedName = index(2, 'FN', 'New Name');
aligned[2].props[editedName].value = 'Corrected';
V.synchronizeMergeSelection(aligned, 2, editedName);
eq('editing a name explicitly selects corrected name only', V.getValues(V.resolveInteractiveMerge(aligned).contact, 'FN'), ['Corrected']);
ok('editing one matching name does not change others', aligned[1].props[index(1, 'FN', 'New Name')].value === 'New Name');
V.setMergeFieldIncluded(aligned, 1, index(1, 'NOTE', 'Same note'), false);
eq('linked note is completely omitted', V.getValues(V.resolveInteractiveMerge(aligned).contact, 'NOTE'), []);
V.setMergeFieldIncluded(aligned, 0, index(0, 'NOTE', 'Same note'), true);
eq('linked note is retained once', V.getValues(V.resolveInteractiveMerge(aligned).contact, 'NOTE'), ['Same note']);
const tied = V.createMergeDraft([alignedA, alignedB]);
eq('ties use primary card', V.getValues(V.resolveInteractiveMerge(tied).contact, 'N'), ['Name;Old;;;']);

console.log('== Label consolidation and non-destructive editing ==');
const labeledCard = (lines, source) => V.parseVCF(['BEGIN:VCARD', 'VERSION:3.0', 'FN:Same Contact', ...lines, 'END:VCARD'].join('\r\n'), source)[0];
const labelA = labeledCard([
  'TEL;TYPE=HOME,CELL:+49 151 23456789', 'EMAIL;TYPE=HOME:user@example.net',
  'ADR;TYPE=HOME:;;Street;City;;;DE',
  'item1.TEL;TYPE=HOME:333333333', 'item1.X-ABLabel:Emergency',
  'item2.EMAIL;TYPE=HOME:custom@example.net', 'item2.X-ABLabel:Personal',
  'TEL;TYPE=WORK:tel:+4915123456789;ext=12', 'TEL;TYPE=HOME:015123456789',
  'TEL;TYPE=HOME;PREF=1:555555555', 'X-OTHER:Keep'
], 'a.vcf');
const labelB = labeledCard([
  'TEL;TYPE=WORK,VOICE:004915123456789', 'EMAIL;TYPE=WORK,PREF:user@EXAMPLE.NET',
  'ADR;TYPE=WORK:;;Street;City;;;DE',
  'item9.TEL;TYPE=WORK:333333333', 'item9.X-ABLabel:Emergency',
  'item2.EMAIL;TYPE=WORK:custom@example.net', 'item2.X-ABLabel:Direct',
  'TEL;TYPE=HOME:tel:+4915123456789;ext=34', 'TEL;TYPE=HOME;PREF=2:555555555'
], 'b.vcf');
const labelSnapshot = JSON.stringify([labelA, labelB]);
const labelDraft = V.createMergeDraft([labelA, labelB]);
let labelResolved = V.resolveInteractiveMerge(labelDraft);
const findLabelProp = (c, name, value) => V.getProps(c, name).find(p => p.value === value);
eq('all standard phone labels combined without treating HOME/WORK specially',
  findLabelProp(labelResolved.contact, 'TEL', '+49 151 23456789').params.TYPE, ['HOME', 'CELL', 'WORK', 'VOICE']);
eq('email labels and preference combined',
  findLabelProp(labelResolved.contact, 'EMAIL', 'user@example.net').params.TYPE, ['HOME', 'WORK', 'PREF']);
eq('address labels combined', V.getProps(labelResolved.contact, 'ADR')[0].params.TYPE, ['HOME', 'WORK']);
eq('equivalent grouped contact field and identical custom label consolidated',
  V.getProps(labelResolved.contact, 'TEL').filter(p => p.value === '333333333').map(p => p.params.TYPE), [['HOME', 'WORK']]);
eq('custom labels with differing names use primary on equal count and richness',
  V.getProps(labelResolved.contact, 'EMAIL').filter(p => p.value === 'custom@example.net').map(p =>
    V.getProps(labelResolved.contact, 'X-ABLABEL').find(label => label.group === p.group).value), ['Personal']);
ok('different extensions not collapsed', V.contactPhones(labelResolved.contact).includes('tel:+4915123456789;ext=12') &&
  V.contactPhones(labelResolved.contact).includes('tel:+4915123456789;ext=34'));
ok('unambiguous matching national number consolidated', !V.contactPhones(labelResolved.contact).includes('015123456789'));
eq('conflicting extra parameters use one primary variant on equal count and richness', V.getProps(labelResolved.contact, 'TEL').filter(p => p.value === '555555555').map(p => p.params.PREF), [['1']]);
const consolidated = labelResolved.entries.find(e => e.prop.name === 'TEL' && e.prop.value === '+49 151 23456789');
eq('all three contributing fields recorded in live consolidation', consolidated.contributors.length, 3);
const omit = new Map([[consolidated.labelKey, new Set(['HOME', 'WORK'])]]);
eq('labels can be individually omitted in final preview', findLabelProp(V.resolveInteractiveMerge(labelDraft, omit).contact,
  'TEL', '+49 151 23456789').params.TYPE, ['CELL', 'VOICE']);
eq('unchecking result labels does not change original drafts', findLabelProp(labelDraft[0], 'TEL', '+49 151 23456789').params.TYPE, ['HOME', 'CELL']);
const plainAndGrouped = V.mergeContacts([labeledCard(['TEL;TYPE=HOME:777777777']), labeledCard(['item1.TEL;TYPE=WORK:777777777', 'item1.X-ABLabel:Emergency'])]);
eq('plain and sole custom association consolidated', V.getProps(plainAndGrouped, 'TEL').length, 1);
eq('sole custom association preserved', getLabel(plainAndGrouped, V.getProps(plainAndGrouped, 'TEL')[0].group), 'Emergency');
eq('plain and grouped TYPE labels preserved', V.getProps(plainAndGrouped, 'TEL')[0].params.TYPE, ['HOME', 'WORK']);
eq('quick merge uses same label consolidation', findLabelProp(V.mergeContacts([labelA, labelB]), 'TEL', '+49 151 23456789').params.TYPE,
  ['HOME', 'CELL', 'WORK', 'VOICE']);
eq('merge keeps inputs intact', JSON.stringify([labelA, labelB]), labelSnapshot);
eq('labels survive export/reimport', findLabelProp(V.parseVCF(V.serializeVCF([labelResolved.contact]))[0],
  'TEL', '+49 151 23456789').params.TYPE, ['HOME', 'CELL', 'WORK', 'VOICE']);
const editDraft = V.createEditDraft(labelA);
eq('unchanged normal editor preserves every property', V.serializeVCF([{props: V.editDraftProps(editDraft)}]), V.serializeVCF([labelA]));
const editPhone = editDraft.props.find(p => p.value === '333333333');
editPhone.value = '333333334';
editPhone.params.TYPE.push('WORK');
const editCopy = {props: V.editDraftProps(editDraft)};
eq('normal editor retains group and edited type', findLabelProp(editCopy, 'TEL', '333333334').params.TYPE, ['HOME', 'WORK']);
eq('normal editor retains corresponding custom label', getLabel(editCopy, editPhone.group), 'Emergency');
function getLabel(c, group) { return V.getProps(c, 'X-ABLABEL').find(p => p.group === group)?.value; }
editPhone.included = false;
eq('omitted phone removes only its associated label', getLabel({props: V.editDraftProps(editDraft)}, editPhone.group), undefined);
eq('other grouped label unchanged', getLabel({props: V.editDraftProps(editDraft)}, 'ITEM2'), 'Personal');
const newLabelIndex = editDraft.props.findIndex(p => p.value === '+49 151 23456789');
ok('custom label can be added to ungrouped field', V.addCustomLabel(editDraft, newLabelIndex));
const custom = editDraft.props[editDraft.props.length - 1];
custom.value = 'New label';
eq('new custom label exported with correct field', getLabel(V.parseVCF(V.serializeVCF([{props: V.editDraftProps(editDraft)}]))[0], editDraft.props[newLabelIndex].group), 'New label');
eq('normal editor does not mutate imported cards before saving', JSON.stringify([labelA, labelB]), labelSnapshot);

console.log('== Country-specific phone matching ==');
const phoneCards = (numbers, name = 'Phone Contact') => numbers.map((number, i) =>
  V.parseVCF(['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + name,
    'TEL;TYPE=' + (i === 0 ? 'HOME' : 'WORK') + ':' + number, 'END:VCARD'].join('\r\n'), 'phone-' + i + '.vcf')[0]);
const matchCases = [
  ['Germany, trunk 0 (short example missed by former last-nine heuristic)', '0123 45678', '+49 123 45678'],
  ['Germany, 00 international notation', '0123 45678', '0049 123 45678'],
  ['Sweden, trunk 0', '070 123 45 67', '+46 70 123 45 67'],
  ['United Kingdom, trunk 0', '020 7946 0958', '+44 20 7946 0958'],
  ['Italy, leading zero is part of national significant number', '06 12345678', '+39 06 12345678'],
  ['Hungary, trunk 06', '06 1 5551234', '+36 1 5551234'],
  ['Russia, trunk 8', '8 915 1234567', '+7 915 1234567'],
  ['Kazakhstan, shared calling code 7', '8 701 1234567', '+7 701 1234567'],
  ['Lithuania, current trunk 0', '0 61234567', '+370 61234567'],
  ['Lithuania, legacy trunk 8', '8 61234567', '+370 61234567'],
  ['Belarus, alternate trunk 0', '0 29 1234567', '+375 29 1234567'],
  ['Belarus, trunk 8', '8 29 1234567', '+375 29 1234567'],
  ['Belarus, alternate trunk 80', '80 29 1234567', '+375 29 1234567'],
  ['NANP, no prefix', '212 555 0123', '+1 212 555 0123'],
  ['NANP, optional trunk 1', '1 (212) 555-0123', '+1 212 555 0123'],
  ['Spain, no national trunk', '612345678', '+34 612345678'],
  ['Poland, no national trunk', '512345678', '+48 512345678'],
  ['Australia, trunk 0', '(02) 12345678', '+61 2 12345678'],
  ['Japan, trunk 0', '03 12345678', '+81 3 12345678'],
  ['South Africa, trunk 0', '011 1234567', '+27 11 1234567'],
  ['Same extension, unchanged', 'tel:012345678;ext=34', 'tel:+4912345678;ext=34'],
];
for (const [description, national, international] of matchCases) {
  const sources = phoneCards([national, international]);
  const snapshot = JSON.stringify(sources);
  const mergedPhone = V.mergeContacts(sources);
  eq(description + ': consolidate into international representation', V.getValues(mergedPhone, 'TEL'), [international]);
  eq(description + ': combine TYPE labels', V.getProps(mergedPhone, 'TEL')[0].params.TYPE, ['HOME', 'WORK']);
  eq(description + ': original sources unchanged', JSON.stringify(sources), snapshot);
  ok(description + ': standalone duplicate score', V.pairScore(V.contactKey(sources[0]), V.contactKey(sources[1])).reasons.includes(V.t('reason_phone')));
  eq(description + ': duplicate group', V.findDuplicateGroups(sources).length, 1);
}
// Isolate the phone signal: exact names alone now suggest duplicates.
const phoneOnlyConfig = V.resolveDuplicateConfig({scores:{nameExact:0}});
const noMatchCases = [
  ['Italy, do not drop significant zero', '612345678', '+39 06 12345678'],
  ['Italy, do not add a zero', '0612345678', '+39 612345678'],
  ['Hungary, wrong trunk prefix', '0 1 5551234', '+36 1 5551234'],
  ['Russia, wrong trunk prefix', '0 915 1234567', '+7 915 1234567'],
  ['Germany, missing trunk/area context', '12345678', '+49 12345678'],
  ['Suffix alone is not a match', '019912345678', '+49 12345678'],
  ['Different explicit calling codes remain distinct', '+49 123456789', '+44 123456789'],
  ['Different extensions remain distinct', 'tel:012345678;ext=34', 'tel:+4912345678;ext=35'],
  ['Extension not silently removed', '012345678', 'tel:+4912345678;ext=34'],
  ['Non-geographical code does not imply a domestic form', '12345678', '+800 12345678'],
  ['Unknown calling code does not imply a domestic form', '012345678', '+999 12345678'],
  ['Complex tel URI requires explicit context', 'tel:012345678;phone-context=example.org', 'tel:+4912345678'],
  ['Short service code not inferred', '0112', '+49112'],
  ['No international anchor, differently prefixed national numbers', '012345678', '812345678'],
];
for (const [description, first, second] of noMatchCases) {
  const sources = phoneCards([first, second]);
  eq(description + ': keep both original values', V.getValues(V.mergeContacts(sources), 'TEL'), [first, second]);
  ok(description + ': no exact duplicate phone score', !V.pairScore(V.contactKey(sources[0]), V.contactKey(sources[1])).reasons.includes(V.t('reason_phone')));
  eq(description + ': no suggestion based on phone match alone', V.findDuplicateGroups(sources, phoneOnlyConfig).length, 0);
}
const ambiguous = phoneCards(['0123456789', '+49123456789', '+44123456789']);
eq('ambiguous national number stays distinct from both international numbers',
  V.getValues(V.mergeContacts(ambiguous), 'TEL'), ['0123456789', '+49123456789', '+44123456789']);
eq('global search refuses ambiguous phone edges even though each pair separately matches',
  V.findDuplicateGroups(ambiguous, phoneOnlyConfig).length, 0);
ok('pair alone has a valid country-aware match', V.pairScore(V.contactKey(ambiguous[0]), V.contactKey(ambiguous[1])).reasons.includes(V.t('reason_phone')));
const ambiguityDraft = V.createMergeDraft(ambiguous);
ambiguityDraft[2].props.find(p => p.name === 'TEL').included = false;
eq('unchecking the conflicting international field resolves ambiguity',
  V.getValues(V.resolveInteractiveMerge(ambiguityDraft).contact, 'TEL'), ['+49123456789']);
eq('trashed international contact does not create ambiguity for suggestions',
  V.findDuplicateGroups([ambiguous[0], ambiguous[1], Object.assign({}, ambiguous[2], {trashed:true})], phoneOnlyConfig).length, 1);
const sameAnchor = phoneCards(['012345678', '+49 12345678', '0049 12345678']);
eq('multiple spellings of a single international anchor are not ambiguous',
  V.getValues(V.mergeContacts(sameAnchor), 'TEL'), ['+49 12345678']);
eq('all contributing labels visible in preview',
  V.getProps(V.resolveInteractiveMerge(V.createMergeDraft(sameAnchor)).contact, 'TEL')[0].params.TYPE, ['HOME', 'WORK']);
const conflictingParams = [labeledCard(['TEL;TYPE=HOME;PREF=1:012345678']),
  labeledCard(['TEL;TYPE=WORK;PREF=2:+4912345678'])];
eq('different parameters consolidate using one variant and the international spelling',
  V.getValues(V.mergeContacts(conflictingParams), 'TEL'), ['+4912345678']);
const countryCustomLabels = [labeledCard(['item1.TEL;TYPE=HOME:012345678', 'item1.X-ABLABEL:Emergency']),
  labeledCard(['item2.TEL;TYPE=WORK:+4912345678', 'item2.X-ABLABEL:Reception'])];
eq('different custom label associations consolidate using one variant',
  V.getValues(V.mergeContacts(countryCustomLabels), 'TEL'), ['+4912345678']);
const countryGroups = [labeledCard(['item1.TEL;TYPE=HOME:012345678', 'item1.X-ABLABEL:Emergency']),
  labeledCard(['TEL;TYPE=WORK:+4912345678'])];
const groupedCountry = V.resolveInteractiveMerge(V.createMergeDraft(countryGroups)).contact;
eq('unambiguous country variant and custom group consolidate',
  V.getValues(groupedCountry, 'TEL'), ['+4912345678']);
eq('custom label remains attached to international result',
  getLabel(groupedCountry, V.getProps(groupedCountry, 'TEL')[0].group), 'Emergency');
eq('country-aware result and labels survive vCard export and re-import',
  V.getProps(V.parseVCF(V.serializeVCF([groupedCountry]))[0], 'TEL')[0].params.TYPE, ['HOME', 'WORK']);

console.log('== Mutually exclusive metadata variants ==');
// A preference expressed as a TYPE label is compatible with WORK.
for (const name of ['EMAIL', 'TEL', 'ADR']) {
  const value = {EMAIL:'maier@example.com', TEL:'+49 123 45678', ADR:';;Office Street;Dresden;;01067;DE'}[name];
  const cards = ['WORK','PREF'].map(type => labeledCard([name + ';TYPE=' + type + ':' + value]));
  const draft = V.createMergeDraft(cards);
  const props = draft.map(c => c.props.find(p => p.name === name));
  const resolve = () => V.resolveInteractiveMerge(draft);
  const output = () => resolve().entries.find(e => e.prop.name === name);
  eq(name + ': WORK and PREF consolidate without alternative metadata', output().metadataVariants.length, 1);
  eq(name + ': both TYPE labels retained', output().prop.params.TYPE, ['WORK','PREF']);
  V.setMergeFieldIncluded(draft, 0, draft[0].props.indexOf(props[0]), false);
  ok(name + ': removing WORK leaves PREF selected', props[1].included);
  eq(name + ': PREF remains in output', output().prop.params.TYPE, ['PREF']);
  V.setMergeFieldIncluded(draft, 0, draft[0].props.indexOf(props[0]), true);
  ok(name + ': restoring WORK leaves PREF selected', props[1].included);
  eq(name + ': reselected WORK and PREF both retained', output().prop.params.TYPE, ['WORK','PREF']);
}

const maierA = labeledCard(['EMAIL;TYPE=PREF;X-CN=Vorzimmer Maier:Maier@example.com'], 'a.vcf');
const maierB = labeledCard(['EMAIL;TYPE=work:maier@example.com'], 'b.vcf');
const maierDraft = V.createMergeDraft([maierB, maierA]);
const currentVariants = new Map();
const currentOmit = new Map();
const resolveMaier = () => V.resolveInteractiveMerge(maierDraft, currentOmit, null, currentVariants);
const entryByName = (result, name) => result.entries.find(e => e.prop.name === name);
const initialMaier = resolveMaier();
const maierEntry = entryByName(initialMaier, 'EMAIL');
eq('case-insensitive email and different parameters create one field with preferred spelling', V.getValues(initialMaier.contact, 'EMAIL'), ['maier@example.com']);
eq('richer metadata preferred even when the plain card is primary', maierEntry.prop.params, {TYPE:['work','PREF'],'X-CN':['Vorzimmer Maier']});
eq('one compatible variant and both contributors recorded', [maierEntry.metadataVariants.length, maierEntry.contributors.length], [1,2]);
eq('additional X-CN does not require a metadata choice', maierEntry.supplementalParams, [{name:'X-CN',values:['Vorzimmer Maier']}]);
eq('only supplemental parameters differ', V.buildMergeRows(maierDraft).find(r=>r.name==='EMAIL').agreement, 'supplemental');
const plainCoord = maierEntry.contributors.find(c => c.cardIndex === 0);
const richCoord = maierEntry.contributors.find(c => c.cardIndex === 1);
ok('no mutually exclusive metadata control for the plain copy', !V.findMergeVariant(initialMaier.entries, plainCoord.cardIndex, plainCoord.propIndex));
ok('no mutually exclusive metadata control for the rich copy', !V.findMergeVariant(initialMaier.entries, richCoord.cardIndex, richCoord.propIndex));
const snapMaier = () => V.editorSnapshot(maierDraft, currentOmit, null, 'merge', currentVariants);
const initMaierSnapshot = snapMaier();
const labelKeyMaier = maierEntry.labelKey;
currentOmit.set(labelKeyMaier + '/params', new Set(['X-CN']));
eq('optional parameter independently omitted while both TYPE labels retained',
  V.getProps(resolveMaier().contact, 'EMAIL').map(p => [p.value,p.params]), [['maier@example.com',{TYPE:['work','PREF']}]]);
ok('manual parameter omission makes editor dirty', snapMaier() !== initMaierSnapshot);
currentOmit.set(labelKeyMaier, new Set(['PREF']));
eq('TYPE choices remain independent of parameter omissions', V.getProps(resolveMaier().contact,'EMAIL')[0].params.TYPE, ['work']);
currentOmit.delete(labelKeyMaier + '/params');
eq('restoring parameter does not disturb TYPE choice', V.getProps(resolveMaier().contact,'EMAIL')[0].params, {TYPE:['work'],'X-CN':['Vorzimmer Maier']});
currentOmit.clear();
eq('restoring optional parameter and TYPE makes editor clean', snapMaier(), initMaierSnapshot);
V.setMergeFieldIncluded(maierDraft, richCoord.cardIndex, richCoord.propIndex, false);
eq('deselected source supplies neither its optional parameter nor its TYPE', V.getProps(resolveMaier().contact,'EMAIL')[0].params, {TYPE:['work']});
V.setMergeFieldIncluded(maierDraft, richCoord.cardIndex, richCoord.propIndex, true);
eq('restoring source restores both labels and supplemental metadata', V.getProps(resolveMaier().contact,'EMAIL')[0].params, maierEntry.prop.params);
V.omitMergeValue(maierDraft, entryByName(resolveMaier(),'EMAIL').contributors);
eq('omit an equivalent value entirely despite distinct metadata', V.getValues(resolveMaier().contact,'EMAIL'), []);
eq('quick merge uses same default and merges case variants', V.getValues(V.mergeContacts([maierB, maierA]), 'EMAIL'), ['maier@example.com']);
const restoredMaier = V.parseVCF(V.serializeVCF([initialMaier.contact]))[0];
eq('selected extension and union of standard labels survive VCF roundtrip', V.getProps(restoredMaier,'EMAIL')[0].params, maierEntry.prop.params);

// The reported Exchange-style example, with anonymized contact details.
const exampleMail = 'l.muster@example.org';
const exampleName = 'Prof. Dr. Liese Muster - Example University (' + exampleMail + ')';
const exampleCards = [
  labeledCard(['EMAIL;X-CN=' + exampleName + ';TYPE=PREF:' + exampleMail]),
  labeledCard(['EMAIL;TYPE=work:' + exampleMail])
];
for (const cards of [exampleCards, exampleCards.slice().reverse()]) {
  const example = V.resolveInteractiveMerge(V.createMergeDraft(cards));
  const result = entryByName(example,'EMAIL');
  eq('reported example has one output address', V.getValues(example.contact,'EMAIL'), [exampleMail]);
  eq('reported example retains full X-CN', result.prop.params['X-CN'], [exampleName]);
  eq('reported example combines WORK and PREF', result.prop.params.TYPE.map(v=>v.toUpperCase()).sort(), ['PREF','WORK']);
  eq('reported example requires no metadata alternatives', result.metadataVariants.length, 1);
  eq('reported example preserves both labels and X-CN on export',
    V.getProps(V.parseVCF(V.serializeVCF([example.contact]))[0], 'EMAIL')[0].params, result.prop.params);
}

const supplementalCases = [
  ['TEL', '+49 123 45678', 'PREF=1', 'PREF', '1'],
  ['TEL', '+49 123 45678', 'X-CN=Office', 'X-CN', 'Office'],
  ['ADR', ';;Street;City;;;DE', 'LABEL="Office, City"', 'LABEL', 'Office, City']
];
for (const [name, value, parameter, key, expected] of supplementalCases) {
  const draft = V.createMergeDraft([
    labeledCard([name + ';TYPE=WORK:' + value]),
    labeledCard([name + ';TYPE=PREF;' + parameter + ':' + value])
  ]);
  const result = entryByName(V.resolveInteractiveMerge(draft),name);
  eq(name + ': supplemental parameter is retained', result.prop.params[key], [expected]);
  eq(name + ': supplemental parameter does not force an either/or choice', result.metadataVariants.length, 1);
  eq(name + ': supplemental parameter and TYPE use soft review', V.buildMergeRows(draft).find(r=>r.name===name).agreement, 'supplemental');
  eq(name + ': both TYPE labels are retained', result.prop.params.TYPE, ['WORK','PREF']);
}

const additive = V.createMergeDraft([
  labeledCard(['EMAIL;X-CN=Office  Name:mail@example.org']),
  labeledCard(['EMAIL;PREF=1:mail@example.org']),
  labeledCard(['EMAIL;X-CN=Office Name:mail@example.org'])
]);
const addResult = entryByName(V.resolveInteractiveMerge(additive),'EMAIL');
eq('complementary supplemental parameters combine, preferring shorter equivalent text',
  addResult.prop.params, {'X-CN':['Office Name'],PREF:['1']});
eq('complementary supplemental parameters create just one metadata variant', addResult.metadataVariants.length, 1);
eq('same TYPE with only additional parameters stays softly reviewable',
  V.buildMergeRows(additive).find(r=>r.name==='EMAIL').agreement, 'supplemental');

for (const parameter of ['VALUE=text','LANGUAGE=en','X-UNKNOWN=opaque']) {
  const draft = V.createMergeDraft([
    labeledCard(['EMAIL;TYPE=WORK:mail@example.org']),
    labeledCard(['EMAIL;TYPE=PREF;'+parameter+';X-CN=Office:mail@example.org'])
  ]);
  eq(parameter + ': non-supplemental metadata still needs a choice',
    entryByName(V.resolveInteractiveMerge(draft),'EMAIL').metadataVariants.length, 2);
  eq(parameter + ': non-supplemental difference stays amber', V.buildMergeRows(draft).find(r=>r.name==='EMAIL').agreement, 'metadata');
}

const maierC = labeledCard(['EMAIL;TYPE=HOME;X-CN=Vorzimmer Maier:maier@example.com'], 'c.vcf');
const maierD = labeledCard(['EMAIL;TYPE=CELL;X-CN=Old Office:maier@example.com'], 'd.vcf');
const linkedDraft = V.createMergeDraft([maierD, maierA, maierC]);
const linkedPrefs = new Map();
const linkedResolve = () => V.resolveInteractiveMerge(linkedDraft, null, null, linkedPrefs);
const linkedInitial = entryByName(linkedResolve(), 'EMAIL');
eq('majority metadata variants count across cards despite differing TYPE and case', linkedInitial.prop.params['X-CN'], ['Vorzimmer Maier']);
eq('identical metadata variants have linked members', linkedInitial.metadataVariants[0].contributors.length, 2);
const linkedCoords = linkedInitial.metadataVariants[0].contributors;
const otherCoord = linkedInitial.metadataVariants[1].contributors[0];
const linkedSnapshot = () => V.editorSnapshot(linkedDraft, null, null, 'merge', linkedPrefs);
const linkedInitialSnapshot = linkedSnapshot();
V.chooseMergeVariant(linkedResolve().entries, linkedPrefs, otherCoord.cardIndex, otherCoord.propIndex, true);
ok('switching genuinely conflicting metadata changes the editor snapshot', linkedSnapshot() !== linkedInitialSnapshot);
eq('switching conflicting X-CN still retains all TYPE labels',
  entryByName(linkedResolve(),'EMAIL').prop.params.TYPE, ['CELL','PREF','HOME']);
for (const coord of linkedCoords) {
  const match = V.findMergeVariant(linkedResolve().entries, coord.cardIndex, coord.propIndex);
  ok('all members of unselected metadata variant are unchecked', match.variant.key !== match.entry.selectedVariantKey);
}
V.chooseMergeVariant(linkedResolve().entries, linkedPrefs, linkedCoords[1].cardIndex, linkedCoords[1].propIndex, true);
for (const coord of linkedCoords) {
  const match = V.findMergeVariant(linkedResolve().entries, coord.cardIndex, coord.propIndex);
  ok('reselecting one member selects all equivalent metadata', match.variant.key === match.entry.selectedVariantKey);
}
eq('returning to default conflicting metadata makes editor clean', linkedSnapshot(), linkedInitialSnapshot);
const repeatedCard = labeledCard(['EMAIL;X-CN=Repeated:maier@example.com','EMAIL;X-CN=Repeated:maier@example.com','EMAIL;X-CN=Repeated:maier@example.com']);
eq('repeated properties in one source do not outvote multiple cards',
  V.getProps(V.mergeContacts([repeatedCard, maierA, maierC]), 'EMAIL')[0].params['X-CN'], ['Vorzimmer Maier']);
eq('missing supplemental metadata in the majority does not discard the only supplied value',
  V.getProps(V.mergeContacts([maierA, maierB, labeledCard(['EMAIL;TYPE=HOME:maier@example.com'])]), 'EMAIL')[0].params['X-CN'], ['Vorzimmer Maier']);
eq('same count and richness prefer primary metadata',
  V.getProps(V.mergeContacts([maierD, maierA]), 'EMAIL')[0].params['X-CN'], ['Old Office']);

const conflictingPhone = V.createMergeDraft(conflictingParams);
const phonePrefs = new Map();
let phoneResult = V.resolveInteractiveMerge(conflictingPhone, null, null, phonePrefs);
eq('phone keeps primary PREF and all TYPE labels',
  V.getProps(phoneResult.contact,'TEL')[0].params, {TYPE:['HOME','WORK'],PREF:['1']});
let phoneAlternative = entryByName(phoneResult,'TEL').metadataVariants[1].contributors[0];
V.chooseMergeVariant(phoneResult.entries, phonePrefs, phoneAlternative.cardIndex, phoneAlternative.propIndex, true);
phoneResult = V.resolveInteractiveMerge(conflictingPhone, null, null, phonePrefs);
eq('choosing alternate phone PREF retains international spelling',
  V.getProps(phoneResult.contact,'TEL').map(p => [p.value,p.params]), [['+4912345678',{TYPE:['HOME','WORK'],PREF:['2']}]]);
const uriVariant = V.mergeContacts([labeledCard(['TEL;VALUE=uri;X-LABEL=Desk:tel:012345678']),
  labeledCard(['TEL;TYPE=WORK:+4912345678'])]);
eq('international spelling retains selected URI syntax', V.getValues(uriVariant,'TEL'), ['tel:+4912345678']);
eq('plain selected spelling is not accidentally converted to tel URI',
  V.getValues(V.mergeContacts([labeledCard(['TEL;X-LABEL=Desk;X-EXTRA=one:012345678']), labeledCard(['TEL;VALUE=uri:tel:+4912345678'])]), 'TEL'), ['+4912345678']);
eq('ambiguous national matches remain separate despite different metadata',
  V.getValues(V.mergeContacts([labeledCard(['TEL;X-LABEL=A:012345678']), labeledCard(['TEL;X-LABEL=B:+4912345678']),
    labeledCard(['TEL;X-LABEL=C:+4412345678'])]), 'TEL'), ['012345678','+4912345678','+4412345678']);
eq('extensions remain separate despite matching base number and conflicting metadata',
  V.getValues(V.mergeContacts([labeledCard(['TEL;X-LABEL=A:tel:+4912345678;ext=1']), labeledCard(['TEL;X-LABEL=B:tel:+4912345678;ext=2'])]), 'TEL'),
  ['tel:+4912345678;ext=1','tel:+4912345678;ext=2']);

console.log('== Source agreement and preferred spelling ==');
const agreementCards = [
  labeledCard(['TEL;TYPE=HOME,CELL:+4912345678', 'EMAIL;TYPE=WORK,INTERNET:User@EXAMPLE.com',
    'item1.EMAIL:Office@Example.com', 'item1.X-ABLABEL:Reception', 'NOTE:Same note', 'TITLE:Manager',
    'ORG:Example', 'URL:https://example.com']),
  labeledCard(['TEL;TYPE=cell,home:0123 45678', 'EMAIL;TYPE=internet,work:user@example.COM',
    'item7.EMAIL:office@example.com', 'item7.X-ABLABEL:Reception', 'NOTE:Same note', 'TITLE:Director',
    'ORG:Example']),
  labeledCard(['TEL;TYPE=CELL,HOME:+49 123 45678', 'EMAIL;TYPE=WORK,INTERNET:user@example.com',
    'item2.EMAIL:office@example.com', 'item2.X-ABLABEL:Old reception', 'NOTE:Same note', 'TITLE:Manager',
    'ORG:Example'])
];
const agreementDraft = V.createMergeDraft(agreementCards);
const agreementRows = () => V.buildMergeRows(agreementDraft);
const rowFor = (name, value) => agreementRows().find(r =>
  r.name === name && r.indices[0] !== null && agreementDraft[0].props[r.indices[0]].value === value);
const commonMail = rowFor('EMAIL', 'User@EXAMPLE.com');
const commonPhone = rowFor('TEL', '+4912345678');
const customMail = rowFor('EMAIL', 'Office@Example.com');
eq('matching mail ignores capitalization and TYPE order/letter case', commonMail.agreement, 'same');
eq('matching phone ignores separators and unambiguous dialing prefix', commonPhone.agreement, 'same');
eq('common note agreed across all three cards', rowFor('NOTE', 'Same note').agreement, 'same');
eq('different custom group label is a metadata disagreement', customMail.agreement, 'metadata');
eq('different title is a value disagreement', rowFor('TITLE', 'Manager').agreement, 'different');
eq('URL present in only one source is neutral', rowFor('URL', 'https://example.com').agreement, 'same');
eq('same formatted name agreed across all cards', rowFor('FN', 'Same Contact').agreement, 'same');
eq('missing structured name placeholders are neutral', agreementRows().find(r => r.name === 'N').agreement, 'same');
const agreementResolved = () => V.resolveInteractiveMerge(agreementDraft);
eq('best existing mail spelling and best spaced international phone spelling exported',
  [V.getValues(agreementResolved().contact, 'EMAIL'), V.getValues(agreementResolved().contact, 'TEL')],
  [['user@example.com','office@example.com'],['+49 123 45678']]);
eq('formatting-only copy reported as equivalent, not a label change',
  agreementResolved().statuses[1][commonPhone.indices[1]], 'merge_duplicate');
for (const row of [commonMail, commonPhone]) {
  V.setMergeFieldIncluded(agreementDraft, 1, row.indices[1], false);
  ok('formatting-only copies toggle off together: ' + row.name, row.indices.every((j, i) => !agreementDraft[i].props[j].included));
  eq('source agreement stays the same when all copies omitted: ' + row.name,
    agreementRows().find(r => r.name === row.name && r.indices[0] === row.indices[0]).agreement, 'same');
  V.setMergeFieldIncluded(agreementDraft, 2, row.indices[2], true);
  ok('formatting-only copies toggle on together: ' + row.name, row.indices.every((j, i) => agreementDraft[i].props[j].included));
}
V.setMergeFieldIncluded(agreementDraft, 0, customMail.indices[0], false);
eq('normalized group-local values toggle only the same metadata',
  customMail.indices.map((j, i) => agreementDraft[i].props[j].included), [false,false,true]);
V.setMergeFieldIncluded(agreementDraft, 1, customMail.indices[1], true);
eq('reselecting matching group reaches all equivalent metadata copies',
  customMail.indices.map((j, i) => agreementDraft[i].props[j].included), [true,true,true]);
const editedMail = agreementDraft[1].props[commonMail.indices[1]];
editedMail.value = 'different@example.com';
V.synchronizeMergeSelection(agreementDraft, 1, commonMail.indices[1]);
eq('changing an actual value removes row agreement', rowFor('EMAIL', 'User@EXAMPLE.com').agreement, 'different');
editedMail.value = 'user@EXAMPLE.com';
V.synchronizeMergeSelection(agreementDraft, 1, commonMail.indices[1]);
eq('restoring equivalent value restores row agreement', rowFor('EMAIL', 'User@EXAMPLE.com').agreement, 'same');
editedMail.params.TYPE = ['HOME'];
V.synchronizeMergeSelection(agreementDraft, 1, commonMail.indices[1]);
eq('different standard labels recognized as mergeable', rowFor('EMAIL', 'User@EXAMPLE.com').agreement, 'labels');
V.setMergeFieldIncluded(agreementDraft, 1, commonMail.indices[1], false);
ok('different TYPE contributes independently even with equivalent value',
  agreementDraft[0].props[commonMail.indices[0]].included && agreementDraft[2].props[commonMail.indices[2]].included);

const sparseAgreement = V.createMergeDraft([
  labeledCard(['ORG:Example','TITLE:Manager','EMAIL;TYPE=HOME:shared@example.com',
    'TEL;PREF=1:+4912345678','ADR;LABEL="First Street":;;;;;;','NOTE:Only here']),
  labeledCard(['NOTE:']),
  labeledCard(['ORG:Example','TITLE:Director','EMAIL;TYPE=WORK:Shared@example.com',
    'TEL;PREF=2:+49 123 45678','ADR;LABEL="Second Street":;;;;;;'])
]);
const sparseRow = name => V.buildMergeRows(sparseAgreement).find(r => r.name === name);
eq('same organization wherever present is neutral', sparseRow('ORG').agreement, 'same');
eq('different actual values still conflict when another source lacks the field', sparseRow('TITLE').agreement, 'different');
eq('equivalent value with mergeable TYPE differences and missing source uses soft classification', sparseRow('EMAIL').agreement, 'labels');
eq('conflicting non-TYPE parameters require a metadata choice, even with missing source', sparseRow('TEL').agreement, 'metadata');
eq('different parameter-only formatted addresses are actual different information', sparseRow('ADR').agreement, 'different');
eq('empty note is not a disagreement with a nonempty note', sparseRow('NOTE').agreement, 'same');
const sparseTitle = sparseRow('TITLE');
sparseAgreement[2].props[sparseTitle.indices[2]].value = ' ';
eq('clearing one conflicting value leaves only one present, so no disagreement', sparseRow('TITLE').agreement, 'same');
const complexAgreement = V.createMergeDraft([
  labeledCard(['item1.TEL;TYPE=HOME:123456789','item1.EMAIL:shared@example.com']),
  labeledCard(['item2.TEL;TYPE=WORK:123456789','item2.EMAIL:shared@example.com'])
]);
eq('complex groups cannot be labeled automatically mergeable',
  V.buildMergeRows(complexAgreement).find(r => r.name === 'TEL').agreement, 'metadata');
const sameLabelGroup = V.createMergeDraft([
  labeledCard(['item1.TEL;TYPE=HOME:+4912345678','item1.X-ABLABEL:Desk']),
  labeledCard(['item2.TEL;TYPE=WORK:+49 123 45678','item2.X-ABLABEL:Desk'])
]);
eq('mergeable owner TYPE differences do not repeat a warning on an unchanged custom label',
  V.buildMergeRows(sameLabelGroup).find(r => r.name === 'X-ABLABEL').agreement, 'same');
eq('owner still displays the subtle TYPE-only classification',
  V.buildMergeRows(sameLabelGroup).find(r => r.name === 'TEL').agreement, 'labels');

const supplementalLabelGroup = V.createMergeDraft([
  labeledCard(['item1.TEL;TYPE=HOME;X-CN=Office:+4912345678','item1.X-ABLABEL:Desk']),
  labeledCard(['item2.TEL;TYPE=WORK:+49 123 45678','item2.X-ABLABEL:Desk'])
]);
const supplementalGroupResult = V.resolveInteractiveMerge(supplementalLabelGroup);
eq('compatible supplemental metadata does not repeat warnings on unchanged associated labels',
  V.buildMergeRows(supplementalLabelGroup).find(r => r.name === 'X-ABLABEL').agreement, 'same');
eq('grouped owner still indicates compatible parameters',
  V.buildMergeRows(supplementalLabelGroup).find(r => r.name === 'TEL').agreement, 'supplemental');
eq('grouped owner retains optional X-CN and both TYPE labels',
  V.getProps(supplementalGroupResult.contact,'TEL')[0].params, {TYPE:['HOME','WORK'],'X-CN':['Office']});
eq('unchanged grouped label survives consolidation',
  getLabel(supplementalGroupResult.contact, V.getProps(supplementalGroupResult.contact,'TEL')[0].group), 'Desk');
const photoAgreement = V.createMergeDraft([
  labeledCard(['PHOTO;VALUE=URI;TYPE=JPEG:https://example.invalid/photo']),
  labeledCard(['PHOTO;VALUE=URI;TYPE=PNG:https://example.invalid/photo'])
]);
eq('same photo reference with conflicting parameters is a metadata disagreement',
  V.buildMergeRows(photoAgreement).find(r => r.name === 'PHOTO').agreement, 'metadata');

console.log('== Source review urgency ==');
const reviewDraft = V.createMergeDraft([
  compareCard(['FN:Paul Max Maier','N:Maier;Paul;Max;;','ORG:Maier GmbH']),
  compareCard(['FN:Paul Max Maier','N:Maier;Paul;Max;;','ORG:Müller GmbH']),
  compareCard(['FN:Paul Maier','N:Maier;Paul;Max;;'])
]);
const reviewRows = V.buildMergeRows(reviewDraft);
const reviewFN = reviewRows.find(r => r.name === 'FN');
const reviewORG = reviewRows.find(r => r.name === 'ORG');
const reviewN = reviewRows.find(r => r.name === 'N');
const review = row => V.mergeRowReview(reviewDraft, row.indices, V.resolveInteractiveMerge(reviewDraft).statuses);
eq('different FN source values are still detected', reviewFN.agreement, 'different');
eq('mutually exclusive name alternatives use lower urgency', review(reviewFN), 'alternative');
eq('conflicting retained organizations need attention', review(reviewORG), 'different');
eq('unchanged structured name is neutral for coloring', review(reviewN), 'same');
V.setMergeFieldIncluded(reviewDraft, 1, reviewORG.indices[1], false);
eq('manually resolving a disagreement reduces its urgency', review(reviewORG), 'alternative');
V.setMergeFieldIncluded(reviewDraft, 1, reviewORG.indices[1], true);
eq('reselecting a conflicting value restores higher urgency', review(reviewORG), 'different');
V.setMergeFieldIncluded(reviewDraft, 0, reviewORG.indices[0], false);
V.setMergeFieldIncluded(reviewDraft, 1, reviewORG.indices[1], false);
eq('omitted disagreement remains visible as alternatives, not neutral', review(reviewORG), 'alternative');
const separateUIDs = V.createMergeDraft([
  labeledCard(['UID:first-id','UID:second-id']), labeledCard(['UID:first-id'])
]);
const separateUIDRows = V.buildMergeRows(separateUIDs).filter(r => r.name === 'UID');
eq('UID differences on separate rows need no review',
  separateUIDRows.map(r => V.mergeRowReview(separateUIDs, r.indices, V.resolveInteractiveMerge(separateUIDs).statuses)),
  ['same','same']);
const reviewAmbiguous = V.createMergeDraft(phoneCards(['0123456789','+49 123456789','+44 123456789']));
const reviewAmbiguousRow = V.buildMergeRows(reviewAmbiguous).find(r => r.name === 'TEL');
eq('ambiguous retained numbers are a real disagreement',
  V.mergeRowReview(reviewAmbiguous, reviewAmbiguousRow.indices, V.resolveInteractiveMerge(reviewAmbiguous).statuses), 'different');
V.setMergeFieldIncluded(reviewAmbiguous, 2, reviewAmbiguousRow.indices[2], false);
eq('remaining national and international numbers now resolve to one value',
  V.mergeRowReview(reviewAmbiguous, reviewAmbiguousRow.indices, V.resolveInteractiveMerge(reviewAmbiguous).statuses), 'alternative');

const bestPhones = values => V.getValues(V.mergeContacts(values.map(value => labeledCard(['TEL:' + value]))), 'TEL');
eq('national numbers prefer existing spaces', bestPhones(['012345678', '0123 45678']), ['0123 45678']);
eq('international spelling wins over more spaced national', bestPhones(['0123 45 678', '+4912345678']), ['+4912345678']);
eq('well-spaced international spelling preferred over compact', bestPhones(['+4912345678', '+49 123 45678']), ['+49 123 45678']);
eq('equally formatted explicit plus preferred over 00', bestPhones(['0049 123 45678', '+49 123 45678']), ['+49 123 45678']);
eq('individual digit spaces are not rewarded', bestPhones(['012345678', '0 1 2 3 4 5 6 7 8']), ['012345678']);
eq('typographic spaces and hyphens are formatting only', bestPhones(['+49 123 45678', '+49\u00a0123\u201145678']), ['+49 123 45678']);
eq('nonbreaking spaced number preferred to compact', bestPhones(['+4912345678', '+49\u202f123\u202f45678']), ['+49\u202f123\u202f45678']);
eq('ties keep the primary/metadata-owner grouping', bestPhones(['0123 45678', '01234 5678']), ['0123 45678']);
eq('does not invent additional spaces', bestPhones(['+4912345678', '004912345678']), ['+4912345678']);
eq('selected URI syntax stays valid when other source uses spaces',
  V.getValues(V.mergeContacts([labeledCard(['TEL;VALUE=uri:tel:+4912345678']), labeledCard(['TEL:+49 123 45678'])]), 'TEL'),
  ['tel:+4912345678']);
eq('explicit 00 converted to a global URI when selected syntax is tel:',
  V.getValues(V.mergeContacts([labeledCard(['TEL;VALUE=uri:tel:+4912345678']), labeledCard(['TEL:0049 123 45678'])]), 'TEL'),
  ['tel:+4912345678']);
eq('matching extensions are preserved in tel URI', bestPhones(['tel:+4912345678;ext=123', 'tel:+49 123 45678;ext=123']), ['tel:+4912345678;ext=123']);
eq('uninterpreted phone values do not become equivalent', bestPhones(['call 123', 'call 1 2 3']), ['call 123','call 1 2 3']);
const bestMail = values => V.getValues(V.mergeContacts(values.map(value => labeledCard(['EMAIL:' + value]))), 'EMAIL');
eq('partial lowercase preference does not invent an absent spelling', bestMail(['USER@example.COM','User@example.com']), ['User@example.com']);
eq('equal uppercase-count ties keep chosen spelling', bestMail(['User@example.com', 'user@Example.com']), ['User@example.com']);
eq('mail aliases are not guessed to be equivalent', bestMail(['user@example.com','user+tag@example.com','u.ser@example.com']),
  ['user@example.com','user+tag@example.com','u.ser@example.com']);
const omittedSpelling = V.createMergeDraft([
  labeledCard(['EMAIL;TYPE=HOME:User@example.com']), labeledCard(['EMAIL;TYPE=WORK:user@example.com'])
]);
V.setMergeFieldIncluded(omittedSpelling, 1, omittedSpelling[1].props.findIndex(p => p.name === 'EMAIL'), false);
eq('preferred spelling never taken from an omitted contributor',
  V.getValues(V.resolveInteractiveMerge(omittedSpelling).contact, 'EMAIL'), ['User@example.com']);
const ambiguousAgreement = V.createMergeDraft(phoneCards(['0123456789','+49 123456789','+44 123456789']));
const ambiguousRow = V.buildMergeRows(ambiguousAgreement).find(r => r.name === 'TEL');
eq('ambiguous national match is not agreement', ambiguousRow.agreement, 'different');
V.setMergeFieldIncluded(ambiguousAgreement, 0, ambiguousRow.indices[0], false);
eq('ambiguous national match does not link international keep checkboxes',
  ambiguousRow.indices.map((j, i) => ambiguousAgreement[i].props[j].included), [false,true,true]);
eq('original imported spelling remains unchanged', V.getValues(agreementCards[0], 'EMAIL')[0], 'User@EXAMPLE.com');

const street = ';;Main Street;City;;12345;DE';
const addressDraft = V.createMergeDraft([
  labeledCard(['item1.ADR;TYPE=HOME;X-CN=Old:'+street,'item1.X-ABLABEL:Home entrance']),
  labeledCard(['item7.ADR;TYPE=WORK;X-CN=New:'+street,'item7.X-ABLABEL:Office entrance']),
  labeledCard(['item2.ADR;TYPE=POSTAL;X-CN=New:'+street,'item2.X-ABLABEL:Office entrance']),
  labeledCard(['ADR;TYPE=HOME:;;Different Street;City;;12345;DE'])
]);
const addressPrefs = new Map();
const addressResolve = () => V.resolveInteractiveMerge(addressDraft, null, null, addressPrefs);
let addressResult = addressResolve();
eq('identical addresses consolidate, distinct address stays separate', V.getValues(addressResult.contact,'ADR'),
  [street,';;Different Street;City;;12345;DE']);
let addressEntry = entryByName(addressResult, 'ADR');
eq('majority address metadata selected', addressEntry.prop.params['X-CN'], ['New']);
eq('all standard address TYPE labels combined', addressEntry.prop.params.TYPE, ['HOME','WORK','POSTAL']);
eq('selected custom label attached to winning address, others omitted', getLabel(addressResult.contact, addressEntry.prop.group), 'Office entrance');
eq('only one associated label retained', V.getValues(addressResult.contact, 'X-ABLABEL'), ['Office entrance']);
const oldAddrCoord = addressEntry.metadataVariants[1].contributors[0];
V.chooseMergeVariant(addressResult.entries, addressPrefs, oldAddrCoord.cardIndex, oldAddrCoord.propIndex, true);
addressEntry = entryByName(addressResolve(),'ADR');
eq('switch address metadata and custom label together', [addressEntry.prop.params['X-CN'], getLabel(addressResolve().contact,addressEntry.prop.group)], [['Old'],'Home entrance']);
const addressRoundtrip = V.parseVCF(V.serializeVCF([addressResolve().contact]))[0];
eq('selected grouped address and label survive export', getLabel(addressRoundtrip, V.getProps(addressRoundtrip,'ADR')[0].group), 'Home entrance');
const addressLabelIndex = addressDraft[0].props.findIndex(p => p.name === 'X-ABLABEL');
V.preserveMergeMetadataChoice(addressDraft, addressPrefs, 0, addressLabelIndex, () => {
  addressDraft[0].props[addressLabelIndex].value = 'Corrected entrance';
});
eq('editing selected metadata label retains the corrected variant',
  getLabel(addressResolve().contact, entryByName(addressResolve(),'ADR').prop.group), 'Corrected entrance');
const unselectedLabelIndex = addressDraft[1].props.findIndex(p => p.name === 'X-ABLABEL');
V.preserveMergeMetadataChoice(addressDraft, addressPrefs, 1, unselectedLabelIndex, () => {
  addressDraft[1].props[unselectedLabelIndex].value = 'Other entrance';
});
eq('editing unselected label does not override manual variant selection',
  getLabel(addressResolve().contact, entryByName(addressResolve(),'ADR').prop.group), 'Corrected entrance');

const sharedGroup = labeledCard(['item1.TEL;X-LABEL=A:123456789','item1.EMAIL:shared@example.org','item1.X-ABLABEL:Shared',
  'item2.ADR:'+street,'item2.X-UNRELATED:Preserve me']);
const independent = labeledCard(['TEL;X-LABEL=B:123456789','ADR;X-CN=Another:'+street]);
const complexMerged = V.mergeContacts([sharedGroup, independent]);
eq('do not remove fields belonging to a shared multi-value group', V.getProps(complexMerged,'TEL').length, 2);
eq('do not discard unrelated grouped data in a metadata variant', V.getValues(complexMerged,'X-UNRELATED'), ['Preserve me']);
eq('preserve address in an unrelated-property group rather than guessing', V.getProps(complexMerged,'ADR').length, 2);
eq('metadata selection does not mutate source cards', V.getProps(maierA,'EMAIL')[0].params, {TYPE:['PREF'],'X-CN':['Vorzimmer Maier']});

console.log('== Missing/empty fields and meaningful parameters ==');
const emptyCard = V.parseVCF([
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:', 'FN:Same Contact', 'N:;;;;',
  'NOTE:', 'NOTE:   ', 'NOTE:Useful note', 'NOTE:\\n\\n',
  'TEL;TYPE=WORK:', 'EMAIL;TYPE=HOME:  ', 'EMAIL:person@example.org',
  'ORG:;;', 'ORG:Actual organisation', 'ADR:;;;;;;', 'ADR;TYPE=HOME:;;;;;;',
  'GENDER:;', 'PHOTO;ENCODING=b;TYPE=PNG:', 'X-EMPTY:', 'X-COUNT:0',
  'X-TEXT:;', 'X-DATA;X-KEY=useful:', 'UID:', 'REV:', 'END:VCARD'
].join('\r\n'), 'empty-source.vcf')[0];
const usefulCard = labeledCard(['N:Contact;Same;;;', 'NOTE:Another useful note', 'TEL;TYPE=CELL:012345678',
  'ADR;TYPE=WORK:;;Main Street;City;;12345;DE', 'NOTE:'], 'useful.vcf');
const originalEmptyCard = JSON.stringify(emptyCard);
const emptyDraft = V.createMergeDraft([emptyCard, usefulCard]);
eq('source empty NOTE rows are absent from merge draft', V.getValues(emptyDraft[0], 'NOTE'), ['Useful note']);
eq('empty phone is not a selectable field in initial draft', V.getValues(emptyDraft[0], 'TEL'), []);
eq('empty structured ADR fields are absent from merge draft', V.getValues(emptyDraft[0], 'ADR'), []);
eq('empty structured ORG does not hide actual organisation', V.contactOrg(emptyCard), 'Actual organisation');
eq('empty first FN does not hide later name', V.contactName(emptyCard), 'Same Contact');
eq('empty notes do not render as blank separators', V.contactNote(emptyCard), 'Useful note');
ok('missing structured name remains available as an editable placeholder',
  emptyDraft[0].props.some(p => p.name === 'N' && p.value === '' && !p.included));
const emptyMerge = V.resolveInteractiveMerge(emptyDraft);
eq('only nonempty notes remain, distinct notes preserved', V.getValues(emptyMerge.contact,'NOTE'), ['Useful note','Another useful note']);
eq('only actual address kept', V.getValues(emptyMerge.contact,'ADR'), [';;Main Street;City;;12345;DE']);
eq('empty phone and email omitted; supplied values retained', [V.getValues(emptyMerge.contact,'TEL'), V.getValues(emptyMerge.contact,'EMAIL')],
  [['012345678'],['person@example.org']]);
eq('empty photo is not retained', V.getValues(emptyMerge.contact,'PHOTO'), []);
eq('zero and punctuation are actual text', [V.getValues(emptyMerge.contact,'X-COUNT'), V.getValues(emptyMerge.contact,'X-TEXT')], [['0'],[';']]);
eq('parameter-only vendor-specific property retained', V.getProps(emptyMerge.contact,'X-DATA')[0].params, {'X-KEY':['useful']});
eq('fully empty extension and empty optional GENDER omitted', [V.getValues(emptyMerge.contact,'X-EMPTY'),V.getValues(emptyMerge.contact,'GENDER')], [[],[]]);
eq('quick merge and interactive merge omit the same empty notes', V.getValues(V.mergeContacts([emptyCard,usefulCard]), 'NOTE'), ['Useful note','Another useful note']);
eq('raw original imported card remains unchanged', JSON.stringify(emptyCard), originalEmptyCard);
eq('empty address/phone comparison cells behave like missing fields', V.buildMergeRows(emptyDraft)
  .filter(row => ['ADR','TEL'].includes(row.name)).map(row => row.indices[0]), [null,null]);

const blankAddressA = labeledCard(['ADR;TYPE=HOME;LABEL="Main Street 12, 12345 City":;;;;;;',
  'item1.ADR:;;;;;;','item1.LABEL:Full formatted address',
  'item2.TEL;TYPE=HOME:', 'item2.X-ABLABEL:Home',
  'item3.EMAIL:','item3.X-INFORMATION:Keep separately',
  'X-VENDOR;X-DATA="one, two":','NOTE;TYPE=WORK:']);
const blankAddressB = labeledCard(['ADR;TYPE=WORK;LABEL="Second Street 5, 98765 City":;;;;;;',
  'ADR;TYPE=WORK;LABEL="Main Street 12, 12345 City":;;;;;;',
  'ADR;GEO="geo:51.05,13.74";TZ=Europe/Berlin:;;;;;;']);
const addressOnly = V.mergeContacts([blankAddressA, blankAddressB]);
const addressProps = V.getProps(addressOnly,'ADR');
eq('formatted-only addresses with different actual data remain separate', addressProps.length, 4);
const mainStreet = addressProps.find(p => p.params.LABEL && p.params.LABEL[0].startsWith('Main'));
eq('quoted address LABEL including comma and whitespace preserved', mainStreet.params.LABEL, ['Main Street 12, 12345 City']);
eq('identical formatted-only address metadata combines standard labels', mainStreet.params.TYPE, ['HOME','WORK']);
eq('address with grouped formatted LABEL kept as a group', V.getValues(addressOnly,'LABEL'), ['Full formatted address']);
ok('grouped formatted LABEL remains attached to empty ADR owner', addressProps.some(p => p.group === V.getProps(addressOnly,'LABEL')[0].group && p.value === ';;;;;;'));
eq('geo-only address retained with exact coordinates/timezone', addressProps.find(p => p.params.GEO).params.GEO, ['geo:51.05,13.74']);
eq('empty grouped phone and its mere custom label omitted', [V.getValues(addressOnly,'TEL'),V.getValues(addressOnly,'X-ABLABEL')], [[],[]]);
eq('unrelated meaningful group property preserved even if an empty owner disappears', V.getValues(addressOnly,'X-INFORMATION'), ['Keep separately']);
const addressOnlyRoundtrip = V.parseVCF(V.serializeVCF([addressOnly]))[0];
eq('formatted-only address survives export with original label contents',
  V.getProps(addressOnlyRoundtrip,'ADR').find(p => p.params.LABEL && p.params.LABEL[0].startsWith('Main')).params.LABEL,
  ['Main Street 12, 12345 City']);
eq('metadata-only extension preserves quoted comma parameter through roundtrip',
  V.getProps(addressOnlyRoundtrip,'X-VENDOR')[0].params['X-DATA'], ['one, two']);
eq('different GEO coordinates not conflated for blank address values', V.getProps(V.mergeContacts([
  labeledCard(['ADR;GEO="geo:51,13":;;;;;;']), labeledCard(['ADR;GEO="geo:52,14":;;;;;;'])]), 'ADR').length, 2);
eq('different grouped formatted-only addresses remain separate', V.getProps(V.mergeContacts([
  labeledCard(['item1.ADR:;;;;;;', 'item1.LABEL:Address A']), labeledCard(['item1.ADR:;;;;;;', 'item1.LABEL:Address B'])]), 'ADR').length, 2);
const groupedLabelDraft = V.createMergeDraft([blankAddressA, usefulCard]);
const groupLabel = groupedLabelDraft[0].props.find(p => p.name === 'LABEL');
groupLabel.included = false;
eq('unchecking only real data on blank grouped ADR also omits its empty owner',
  V.getProps(V.resolveInteractiveMerge(groupedLabelDraft).contact,'ADR').filter(p => p.group).length, 0);

const noteIndex = emptyDraft[0].props.findIndex(p => p.name === 'NOTE');
emptyDraft[0].props[noteIndex].value = '  ';
V.synchronizeMergeSelection(emptyDraft, 0, noteIndex);
eq('clearing a field during interactive edit marks it empty', V.resolveInteractiveMerge(emptyDraft).statuses[0][noteIndex], 'merge_empty');
eq('cleared note omitted at resolution even if previously selected', V.getValues(V.resolveInteractiveMerge(emptyDraft).contact,'NOTE'), ['Another useful note']);
emptyDraft[0].props[noteIndex].value = 'Corrected note';
V.synchronizeMergeSelection(emptyDraft, 0, noteIndex);
ok('typing a replacement into a cleared selected field retains it', V.getValues(V.resolveInteractiveMerge(emptyDraft).contact,'NOTE').includes('Corrected note'));

const emptyEdit = V.createEditDraft(emptyCard);
eq('normal editor hides original empty optional fields', V.getValues(emptyEdit, 'NOTE'), ['Useful note']);
emptyEdit.props.find(p => p.name === 'NOTE').value = '';
eq('normal editor does not save a cleared note', V.getValues({props:V.editDraftProps(emptyEdit)},'NOTE'), []);
const addedNote = {name:'NOTE', group:null, params:{}, value:'', binary:false, included:true};
emptyEdit.props.push(addedNote);
eq('new but unfilled field is not saved', V.getValues({props:V.editDraftProps(emptyEdit)},'NOTE'), []);
addedNote.value = 'New note';
eq('new field becomes present once entered', V.getValues({props:V.editDraftProps(emptyEdit)},'NOTE'), ['New note']);
const directExport = V.parseVCF(V.serializeVCF([emptyCard]))[0];
eq('unmerged cleaned VCF export removes genuinely blank fields', V.getValues(directExport,'NOTE'), ['Useful note']);
eq('export generates required structured name from existing FN', V.getValues(directExport,'N'), ['Contact;Same;;;']);
eq('unmerged export does not emit an empty duplicate FN', V.getValues(directExport,'FN'), ['Same Contact']);
eq('unmerged export preserves parameter-only unknown extension', V.getProps(directExport,'X-DATA')[0].params, {'X-KEY':['useful']});
eq('CSV also ignores blank email values and empty note rows',
  V.serializeCSV([emptyCard]).split('\r\n')[1].split(',').slice(4), ['person@example.org','Actual organisation','Useful note']);
eq('a nameless card exports structural placeholders, not invented personal data',
  ['FN','N'].map(name => V.getValues(V.parseVCF(V.serializeVCF([V.parseVCF('BEGIN:VCARD\r\nTEL:123456789\r\nEND:VCARD')[0]]))[0],name)),
  [[''],[';;;;']]);
const blankNameOnly = V.parseVCF('BEGIN:VCARD\r\nN:;;;;\r\nEMAIL:fallback@example.org\r\nEND:VCARD')[0];
eq('blank N cannot prevent useful fallback display name', V.contactName(blankNameOnly), 'fallback@example.org');
const solelyBlank = ['BEGIN:VCARD','VERSION:3.0','FN:','N:;;;;','TEL;TYPE=HOME:','EMAIL:','ORG:;;','END:VCARD'].join('\r\n');
eq('empty name, phone, email and organisation never produce duplicate suggestions',
  V.findDuplicateGroups([V.parseVCF(solelyBlank)[0],V.parseVCF(solelyBlank)[0]]).length, 0);
eq('quoted legacy TYPE lists still parsed as separate standard labels',
  V.getProps(labeledCard(['TEL;TYPE="HOME,VOICE":123456789']),'TEL')[0].params.TYPE, ['HOME','VOICE']);

const emptyTemplate = V.parseVCF('BEGIN:VCARD\r\nFN:Same Contact\r\nN;SORT-AS=Contact:;;;;\r\nEND:VCARD')[0];
const filledTemplateMerge = V.resolveInteractiveMerge(V.createMergeDraft([emptyTemplate]));
eq('metadata-bearing missing name is generated without dropping its data parameter',
  V.getProps(filledTemplateMerge.contact,'N').map(p => [p.value,p.params]), [['Contact;Same;;;',{'SORT-AS':['Contact']}]]);
const realUID = V.mergeContacts([labeledCard(['UID;X-REF=x:']),labeledCard(['UID:real-id'])]);
eq('empty UID cannot override actual UID', V.getValues(realUID,'UID'), ['real-id']);

console.log('== Exclusive UID selection ==');
const uidCards = V.parseVCF(['primary-id','alternate-id','alternate-id'].map(uid =>
  ['BEGIN:VCARD','VERSION:3.0','FN:Same Contact','EMAIL:same@example.org','UID:'+uid,'END:VCARD'].join('\r\n')
).join('\r\n'), 'same-source.vcf');
const uidOriginals = JSON.stringify(uidCards);
const uidDraft = V.createMergeDraft(uidCards);
const uidIndices = uidDraft.map(c => c.props.findIndex(p => p.name === 'UID'));
const uidChecks = () => uidIndices.map((j, i) => uidDraft[i].props[j].included);
const uidResult = () => V.resolveInteractiveMerge(uidDraft);
eq('primary UID selected even when alternate UID occurs more often in same file', uidChecks(), [true,false,false]);
eq('only selected UID is exported', V.getValues(uidResult().contact, 'UID'), ['primary-id']);
eq('UID omission status matches initial selection', uidResult().statuses.map((r,i) => r[uidIndices[i]]),
  ['merge_kept','merge_excluded','merge_excluded']);
const uidInitial = V.editorSnapshot(uidDraft, null, null, 'merge');
V.setMergeFieldIncluded(uidDraft, 2, uidIndices[2], true);
eq('selecting one alternate UID selects identical copies and deselects primary', uidChecks(), [false,true,true]);
eq('duplicate UID retained once', V.getValues(uidResult().contact,'UID'), ['alternate-id']);
eq('duplicate UID correctly marked as retained information', uidResult().statuses.map((r,i) => r[uidIndices[i]]),
  ['merge_excluded','merge_kept','merge_duplicate']);
ok('choosing a different UID counts as an unsaved change', V.editorSnapshot(uidDraft,null,null,'merge') !== uidInitial);
V.setMergeFieldIncluded(uidDraft, 0, uidIndices[0], true);
eq('reselecting default restores clean snapshot', V.editorSnapshot(uidDraft,null,null,'merge'), uidInitial);
V.setMergeFieldIncluded(uidDraft, 0, uidIndices[0], false);
eq('optional UID can be entirely omitted', uidChecks(), [false,false,false]);
eq('no UID retained or generated', V.getValues(V.parseVCF(V.serializeVCF([uidResult().contact]))[0],'UID'), []);
const uidEmailIndex = uidDraft[1].props.findIndex(p => p.name === 'EMAIL');
uidDraft[1].props[uidEmailIndex].value = 'changed@example.org';
V.synchronizeMergeSelection(uidDraft, 1, uidEmailIndex);
eq('editing an unrelated field does not restore an omitted UID', uidChecks(), [false,false,false]);
uidDraft[1].props[uidIndices[1]].value = 'corrected-id';
V.synchronizeMergeSelection(uidDraft, 1, uidIndices[1]);
eq('editing an alternate UID explicitly selects it', uidChecks(), [false,true,false]);
eq('corrected UID retained', V.getValues(uidResult().contact,'UID'), ['corrected-id']);
uidDraft[1].props[uidIndices[1]].value = '';
V.synchronizeMergeSelection(uidDraft, 1, uidIndices[1]);
eq('clearing selected UID omits it without silently selecting another', uidChecks(), [false,false,false]);
eq('original same-file cards remain unchanged', JSON.stringify(uidCards), uidOriginals);
eq('quick merge retains primary UID unchanged', V.getValues(V.mergeContacts(uidCards),'UID'), ['primary-id']);
const uidBlankDraft = V.createMergeDraft([labeledCard(['UID;X-REF=x:']),labeledCard(['UID:real-id'])]);
eq('interactive default prefers actual UID to blank UID with metadata',
  uidBlankDraft.map(c => c.props.find(p => p.name === 'UID').included), [false,true]);
const uidMetadataOnly = V.createMergeDraft([labeledCard(['UID;X-REF=x:']),labeledCard(['UID;X-REF=y:'])]);
eq('preserve one metadata-bearing UID when no actual UID exists', V.getProps(V.resolveInteractiveMerge(uidMetadataOnly).contact,'UID')
  .map(p => p.params), [{'X-REF':['x']}]);
const multiUID = V.createMergeDraft([labeledCard(['UID:first','UID:second']),labeledCard(['UID:third'])]);
eq('multiple UID properties in one source also use exclusive selection',
  multiUID.flatMap(c => c.props.filter(p => p.name === 'UID').map(p => p.included)), [true,false,false]);

console.log('== Whitespace-only equivalence and shortest existing spelling ==');
const whitespaceLong = compareCard([
  'FN:  Paul   Max Maier  ',
  'N: Maier  ; Paul  ; Max ; ; ',
  'ORG: Maier   GmbH ;  Sales ',
  'TITLE: Senior   Manager ',
  'NOTE:  Same   note  ',
  'X-TEXT:  Same   custom value  ',
  'TEL;TYPE=HOME: +49  123 45678 ',
  'EMAIL;TYPE=WORK;X-CN=Main  Office: paul@example.org  ',
  'ADR;TYPE=HOME: ; ; Main   Street ; Dresden ; ; 01067 ; DE ',
  'SORT-STRING:Paul   Max Maier',
  'item1.EMAIL: office@example.org ',
  'item1.X-ABLABEL:  Front   Desk  ',
  'ADR;LABEL="Office   address":;;;;;;',
  'URL: https://example.org/path '
]);
const whitespaceShort = compareCard([
  'FN:Paul Max Maier',
  'N:Maier;Paul;Max;;',
  'ORG:Maier GmbH;Sales',
  'TITLE:Senior Manager',
  'NOTE:Same note',
  'X-TEXT:Same custom value',
  'TEL;TYPE=HOME:+49 123 45678',
  'EMAIL;TYPE=WORK;X-CN=Main Office:paul@example.org',
  'ADR;TYPE=HOME:;;Main Street;Dresden;;01067;DE',
  'SORT-STRING:Paul Max Maier',
  'item7.EMAIL:office@example.org',
  'item7.X-ABLABEL:Front Desk',
  'ADR;LABEL="Office address":;;;;;;',
  'URL:https://example.org/path'
]);
const whitespaceCards = [whitespaceLong, whitespaceShort];
const whitespaceOriginals = JSON.stringify(whitespaceCards);
const whitespaceDraft = V.createMergeDraft(whitespaceCards);
const whitespaceRows = V.buildMergeRows(whitespaceDraft);
const wsResolved = () => V.resolveInteractiveMerge(whitespaceDraft);
for (const name of ['FN','N','ORG','TITLE','NOTE','X-TEXT','TEL','SORT-STRING','X-ABLABEL','URL']) {
  const row = whitespaceRows.find(r => r.name === name);
  eq(name + ': whitespace-only variations have no disagreement', row.agreement, 'same');
  ok(name + ': both whitespace-equivalent sources checked', row.indices.every((j,i)=>j !== null && whitespaceDraft[i].props[j].included));
  eq(name + ': shortest existing spelling survives interactive merge', V.getValues(wsResolved().contact,name), V.getValues(whitespaceShort,name));
  eq(name + ': shortest existing spelling survives quick merge', V.getValues(V.mergeContacts(whitespaceCards),name), V.getValues(whitespaceShort,name));
}
eq('whitespace-only names do not prevent automatic merging', V.hasNameConflict(whitespaceCards), false);
eq('all equivalent address and email values consolidate', V.getValues(wsResolved().contact,'ADR'), V.getValues(whitespaceShort,'ADR'));
eq('email values and grouped label consolidate to shorter variants', V.getValues(wsResolved().contact,'EMAIL'), V.getValues(whitespaceShort,'EMAIL'));
eq('same normalized text parameters produce one metadata variant',
  wsResolved().entries.find(e=>e.prop.name==='EMAIL' && !e.prop.group).metadataVariants.length, 1);
eq('shorter human-readable metadata retained', V.getProps(wsResolved().contact,'EMAIL').find(p=>!p.group).params['X-CN'], ['Main Office']);
eq('shorter formatted address parameter retained without losing address',
  V.getProps(wsResolved().contact,'ADR').find(p=>p.params.LABEL).params.LABEL, ['Office address']);
eq('all equivalent grouped label data retained', V.getValues(wsResolved().contact,'X-ABLABEL'), ['Front Desk']);
const wsNoteRow = whitespaceRows.find(r=>r.name==='NOTE');
V.setMergeFieldIncluded(whitespaceDraft,1,wsNoteRow.indices[1],false);
eq('whitespace-equivalent copies toggle off together', wsNoteRow.indices.map((j,i)=>whitespaceDraft[i].props[j].included), [false,false]);
eq('omitted copies supply no data', V.getValues(wsResolved().contact,'NOTE'), []);
V.setMergeFieldIncluded(whitespaceDraft,0,wsNoteRow.indices[0],true);
eq('whitespace-equivalent copies toggle on together', wsNoteRow.indices.map((j,i)=>whitespaceDraft[i].props[j].included), [true,true]);
eq('shortest note source is marked as kept', wsResolved().statuses.map((r,i)=>r[wsNoteRow.indices[i]]), ['merge_duplicate','merge_kept']);
eq('whitespace normalization never mutates imported source cards', JSON.stringify(whitespaceCards), whitespaceOriginals);

const shortButNotCanonical = V.mergeContacts([
  compareCard(['FN:Same','NOTE:one    two','ORG:  One   Co  ']),
  compareCard(['FN:Same','NOTE:one  two'])
]);
eq('uses a shorter existing spelling instead of inventing a normalized value', V.getValues(shortButNotCanonical,'NOTE'), ['one  two']);
eq('a unique value is not rewritten', V.getValues(shortButNotCanonical,'ORG'), ['  One   Co  ']);
eq('phone format preferences still favor reasonable spacing rather than compact digits',
  bestPhones(['+49  123 45678','+49 123 45678','+4912345678']), ['+49 123 45678']);
eq('extra spaces in otherwise identical national phone formatting retain shortest existing spelling',
  bestPhones(['0123    45678','0123  45678']), ['0123  45678']);
eq('uninterpreted phone values differ only by whitespace retain shorter existing text',
  bestPhones(['Call   reception','Call reception']), ['Call reception']);
eq('email case preference survives whitespace comparison', bestMail([' USER@example.com  ','user@example.com']), ['user@example.com']);
eq('quoted local parts with different internal spaces stay distinct',
  bestMail(['"a  b"@example.com','"a b"@example.com']), ['"a  b"@example.com','"a b"@example.com']);

const noFlatten = V.mergeContacts([
  compareCard(['FN:Same',String.raw`NOTE:Line one\nLine two`,
    'URL:https://example.org/a  b','X-ALT-NOTE;FMTTYPE=text/html:<pre>a  b</pre>',
    String.raw`ADR:;;Street A\,Street B;City;;;DE`,String.raw`ORG:Company\; Unit`]),
  compareCard(['FN:Same','NOTE:Line one Line two',
    'URL:https://example.org/a b','X-ALT-NOTE;FMTTYPE=text/html:<pre>a b</pre>',
    'ADR:;;Street A,Street B;City;;;DE','ORG:Company;Unit'])
]);
for (const name of ['NOTE','URL','X-ALT-NOTE','ADR','ORG']) {
  eq(name + ': structural, URI and markup differences are not collapsed', V.getProps(noFlatten,name).length, 2);
}
eq('line breaks remain in normalized text', V.normalizeSpaces('  First   line\nSecond  line  '), 'First line\nSecond line');
const whitespaceMirror = V.createMergeDraft([
  compareCard(['FN: Paul   Maier ','SORT-STRING:Paul Maier']),
  compareCard(['FN:Paul Maier','SORT-STRING:Paul  Maier'])
]);
eq('sort mirrors are recognized despite whitespace variations', V.getValues(V.resolveInteractiveMerge(whitespaceMirror).contact,'SORT-STRING'), ['Paul Maier']);
eq('all whitespace-normalized sort mirrors stay neutral', V.buildMergeRows(whitespaceMirror).find(r=>r.name==='SORT-STRING').agreement,'same');

console.log('== Technical transport parameters ==');
const transportCards = [
  compareCard(['FN;CHARSET=UTF-8;ENCODING=8BIT:Same Name',
    'N;CHARSET=utf8:Name;Same;;;', 'EMAIL;TYPE=HOME;CHARSET=UTF-8:same@example.org',
    'NOTE;CHARSET=US-ASCII;ENCODING=7BIT:Same note',
    'KEY;ENCODING=BASE64;TYPE=X509:YWJj']),
  compareCard(['FN:Same Name','N:Name;Same;;;','EMAIL;TYPE=HOME:same@example.org',
    'NOTE:Same note','KEY;ENCODING=B;TYPE=X509:YWJj'])
];
const transportOriginals = JSON.stringify(transportCards);
const transportDraft = V.createMergeDraft(transportCards);
const transportRows = V.buildMergeRows(transportDraft);
for (const name of ['FN','N','EMAIL','NOTE','KEY']) {
  const row = transportRows.find(r => r.name === name);
  eq(name + ' transport variants do not trigger disagreement', row.agreement, 'same');
  ok(name + ' matching transport variants are selected together',
    transportDraft.every((c,i) => c.props[row.indices[i]].included));
  V.setMergeFieldIncluded(transportDraft, 1, row.indices[1], false);
  // Name singletons with no different candidate may be regenerated from
  // the other name later, but their sources must still toggle together.
  ok(name + ' matching transport variants uncheck together',
    transportDraft.every((c,i) => !c.props[row.indices[i]].included));
  V.setMergeFieldIncluded(transportDraft, 0, row.indices[0], true);
}
const transportOutput = V.resolveInteractiveMerge(transportDraft);
for (const name of ['FN','N','EMAIL','NOTE','KEY']) {
  eq(name + ' is exported only once', V.getProps(transportOutput.contact,name).length, 1);
}
eq('understood transport parameters do not create extra email metadata variants',
  transportOutput.entries.find(e => e.prop.name === 'EMAIL').metadataVariants.length, 1);
const transportExport = V.parseVCF(V.serializeVCF([transportOutput.contact]))[0];
eq('UTF-8 export omits redundant per-property charset and 7/8-bit declarations',
  transportExport.props.filter(p => p.params.CHARSET || (p.params.ENCODING || []).some(v=>/^[78]BIT$/i.test(v))).length, 0);
eq('base64 data retains normalized export encoding', V.getProps(transportExport,'KEY')[0].params, {ENCODING:['b'],TYPE:['X509']});
eq('binary payload remains unchanged', V.getValues(transportExport,'KEY'), ['YWJj']);
eq('recognized binary encoding is not displayed as contact metadata',
  V.reviewParams(V.getProps(transportCards[0],'KEY')[0]), {TYPE:['X509']});
eq('original parameter declarations remain in source cards', JSON.stringify(transportCards), transportOriginals);

const semantic = V.createMergeDraft([
  compareCard(['FN:Same','EMAIL;TYPE=HOME;CHARSET=UTF-8;VALUE=text;LANGUAGE=en;X-CN=Office:mail@example.org',
    'NOTE;FMTTYPE=text/plain;LANGUAGE=en:Text']),
  compareCard(['FN:Same','EMAIL;TYPE=HOME;VALUE=text;LANGUAGE=sv;X-CN=Office:mail@example.org',
    'NOTE;FMTTYPE=text/html;LANGUAGE=sv:Text'])
]);
eq('language and note format remain meaningful metadata',
  V.buildMergeRows(semantic).filter(r=>['EMAIL','NOTE'].includes(r.name)).map(r=>r.agreement), ['metadata','metadata']);
eq('known default text transport removed while semantic parameters remain',
  V.reviewParams(V.getProps(semantic[0],'EMAIL')[0]), {TYPE:['HOME'],VALUE:['text'],LANGUAGE:['en'],'X-CN':['Office']});
const legacy = compareCard(['FN:Same','NOTE;CHARSET=ISO-8859-1;ENCODING=X-UNKNOWN;X-CN=Legacy:Note']);
eq('unrecognized transfer encoding and legacy charset are not silently hidden or discarded',
  V.reviewParams(V.getProps(legacy,'NOTE')[0]), {CHARSET:['ISO-8859-1'],ENCODING:['X-UNKNOWN'],'X-CN':['Legacy']});
eq('legacy/unknown parameters survive export', V.getProps(V.parseVCF(V.serializeVCF([legacy]))[0],'NOTE')[0].params,
  {CHARSET:['ISO-8859-1'],ENCODING:['X-UNKNOWN'],'X-CN':['Legacy']});
const qpTransport = V.createMergeDraft([
  compareCard(['FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:J=C3=B6rg']),
  compareCard(['FN:Jörg'])
]);
eq('decoded quoted-printable is identical to literal UTF-8 name',
  V.buildMergeRows(qpTransport).find(r=>r.name==='FN').agreement, 'same');

console.log('== Structured merge component editing ==');
// The majority name wins, but the omitted alternative's differing
// components remain discernible. Empty components are compared as well.
const componentReviewDraft = V.createMergeDraft([
  compareCard(['FN:Prof. Dr. Liese Muster','N:Muster;Prof. Dr. Liese;;;',
    'ADR;TYPE=WORK:;;Old Street;Dresden;;01067;DE','ORG:Example;Old Department']),
  compareCard(['FN:Prof. Dr. Liese Muster','N:Muster;Liese;;Prof. Dr.;',
    'ADR;TYPE=WORK:;;New Street;Dresden;;01067;DE','ORG:Example;Current Department']),
  compareCard(['FN:Prof. Dr. Liese Muster','N:Muster;Liese;;Prof. Dr.;',
    'ADR;TYPE=WORK:;;New Street;Leipzig;;04109;DE','ORG:Example;Current Department'])
]);
const componentReviewRow = name => V.buildMergeRows(componentReviewDraft).find(r=>r.name===name);
const componentReview = (name, index) => V.mergeComponentReview(componentReviewDraft,
  componentReviewRow(name).indices, V.resolveInteractiveMerge(componentReviewDraft).statuses, index);
const selectComponentOwner = (name, cardIndex, included) => V.setMergeFieldIncluded(componentReviewDraft, cardIndex,
  componentReviewRow(name).indices[cardIndex], included);
eq('majority structured name is selected',
  V.getValues(V.resolveInteractiveMerge(componentReviewDraft).contact,'N'), ['Muster;Liese;;Prof. Dr.;']);
eq('matching family names stay neutral even in rejected source', componentReview('N',0), ['same','same','same']);
eq('rejected given name is highlighted, retained names are neutral', componentReview('N',1), ['alternative','same','same']);
eq('rejected blank prefix is highlighted when retained prefix is populated', componentReview('N',3), ['alternative','same','same']);
eq('identical empty suffixes stay neutral', componentReview('N',4), ['same','same','same']);
selectComponentOwner('N',0,true);
eq('choosing the minority reverses component highlighting', componentReview('N',1), ['same','alternative','alternative']);
eq('rejected nonempty prefixes are highlighted', componentReview('N',3), ['same','alternative','alternative']);
selectComponentOwner('N',1,true);
eq('restoring majority restores the component diff', componentReview('N',1), ['alternative','same','same']);

eq('all retained streets with different values get strong emphasis', componentReview('ADR',2), ['different','different','different']);
selectComponentOwner('ADR',0,false);
eq('omitted street differs; retained matching streets are neutral', componentReview('ADR',2), ['alternative','same','same']);
eq('omitted city matching a retained city is neutral even when retained cities disagree', componentReview('ADR',3), ['same','different','different']);
selectComponentOwner('ADR',2,false);
eq('both rejected cities are compared to remaining retained city', componentReview('ADR',3), ['same','same','alternative']);
eq('omitted postal code matching retained one is neutral', componentReview('ADR',5), ['same','same','alternative']);
selectComponentOwner('ADR',1,false);
eq('all omitted addresses have omission tint but no retained comparison target', componentReview('ADR',2), ['same','same','same']);
selectComponentOwner('ADR',1,true);
selectComponentOwner('ADR',0,true);
eq('selecting old street restores stronger retained conflict', componentReview('ADR',2), ['different','different','same']);

selectComponentOwner('ORG',0,false);
eq('omitted organization name is unchanged', componentReview('ORG',0), ['same','same','same']);
eq('omitted department receives component highlight', componentReview('ORG',1), ['alternative','same','same']);

const missingComponentDraft = V.createMergeDraft([
  compareCard(['FN:Same','ADR:;;Old  Street;City;;;DE']),
  compareCard(['FN:Same','ADR:;;Old Street;City;;;DE']),
  compareCard(['FN:Same'])
]);
const missingComponentRow = V.buildMergeRows(missingComponentDraft).find(r=>r.name==='ADR');
eq('normalized equivalent values and missing whole address are neutral',
  V.mergeComponentReview(missingComponentDraft, missingComponentRow.indices,
    V.resolveInteractiveMerge(missingComponentDraft).statuses, 2), ['same','same','same']);

const structuredCard = compareCard([
  'FN:Paul Max Maier',
  String.raw`N:Maier\;Smith;Paul,Max;A\,B;Dr.;;Second surname;III`,
  String.raw`ADR;TYPE=WORK;X-CN=Office:;Suite\, 2;Main Street\nAnnex,Other Street;Dresden;Sachsen;01067;DE;Room 4`,
  String.raw`ORG:Maier\; GmbH;Sales;Europe\, West`
]);
const structuredOriginal = JSON.stringify(structuredCard);
const structuredDraft = V.createMergeDraft([structuredCard]);
const componentProp = name => structuredDraft[0].props.find(p => p.name === name);
const cN = componentProp('N'), cADR = componentProp('ADR'), cORG = componentProp('ORG');
eq('literal semicolon is decoded within name component', V.structuredComponentItems(cN,0), ['Maier;Smith']);
eq('name list entries remain distinct', V.structuredComponentItems(cN,1), ['Paul','Max']);
eq('escaped comma is one literal name', V.structuredComponentItems(cN,2), ['A,B']);
eq('address supports newline and comma list separately', V.structuredComponentItems(cADR,2), ['Main Street\nAnnex','Other Street']);
eq('extended N count includes imported extra fields', V.structuredComponentCount('N',[cN]), 7);
eq('extended ADR count includes imported extra fields', V.structuredComponentCount('ADR',[cADR]), 8);
eq('ordinary N displays five components', V.structuredComponentCount('N',[{value:'Family;Given;;;'}]), 5);
eq('ordinary ADR displays seven components', V.structuredComponentCount('ADR',[{value:';;Street;City;;;'}]), 7);
eq('ORG component count includes all hierarchy levels', V.structuredComponentCount('ORG',[cORG]), 3);
eq('ORG displays at least organization and department', V.structuredComponentCount('ORG',[{value:'Acme'}]), 2);
eq('Swedish component labels', V.structuredComponentLabel('N',0), 'Efternamn');
V.setLang('en');
eq('English labels for extended name and postal address',
  [V.structuredComponentLabel('N',5),V.structuredComponentLabel('ADR',7),V.structuredComponentLabel('ORG',3)],
  ['Secondary surname','Room/suite','Unit 3']);
V.setLang('sv');
V.setStructuredComponent(cN,0,0,'Maier; Jr., Test\\');
V.setStructuredComponent(cN,1,1,'Maxwell');
V.setStructuredComponent(cADR,2,0,'New Street, 12; Building\nRear');
V.setStructuredComponent(cORG,3,0,'North; West');
eq('editing one component does not rewrite other components', V.structuredComponentItems(cN,2), ['A,B']);
eq('edited name preserves other list items', V.structuredComponentItems(cN,1), ['Paul','Maxwell']);
eq('edited address preserves other list items', V.structuredComponentItems(cADR,2), ['New Street, 12; Building\nRear','Other Street']);
eq('edited address retains parameters', cADR.params, {TYPE:['WORK'],'X-CN':['Office']});
eq('extra organization unit is appended', V.structuredComponentItems(cORG,3), ['North; West']);
const structuredResult = V.resolveInteractiveMerge(structuredDraft).contact;
const structuredRoundtrip = V.parseVCF(V.serializeVCF([structuredResult]))[0];
for (const name of ['N','ADR','ORG']) {
  eq(name + ' retains escaped punctuation and list structure through export/import',
    V.getValues(structuredRoundtrip,name), V.getValues(structuredResult,name));
}
eq('extended address room is not discarded when editing street', V.structuredComponentItems(V.getProps(structuredRoundtrip,'ADR')[0],7), ['Room 4']);
eq('original contacts remain immutable', JSON.stringify(structuredCard), structuredOriginal);
const emptyName = {name:'N', value:'', params:{}};
V.setStructuredComponent(emptyName,1,0,'Given');
eq('new structured name fills correct component positions', emptyName.value, ';Given;;;');
const emptyOrg = {name:'ORG', value:'Acme', params:{}};
V.setStructuredComponent(emptyOrg,2,0,'Division');
eq('new organization unit inserts missing department separator', emptyOrg.value, 'Acme;;Division');
V.setStructuredComponent(emptyOrg,2,0,'');
eq('clearing newly added ORG unit restores initial value', emptyOrg.value, 'Acme');
const listsVsLiteral = V.mergeContacts([
  compareCard(['FN:Same','ADR:;;Street A,Street B;City;;;DE']),
  compareCard(['FN:Same',String.raw`ADR:;;Street A\,Street B;City;;;DE`])
]);
eq('literal comma and list delimiter do not make addresses equivalent', V.getProps(listsVsLiteral,'ADR').length, 2);

console.log('== Automatic sort keys ==');
const sortCards = [
  compareCard(['FN:Paul Maier','N:Maier;Paul;;;','SORT-STRING:Paul Maier']),
  compareCard(['FN:Paul Max Maier','N:Maier;Paul;Max;;','SORT-STRING:Paul Max Maier']),
  compareCard(['FN:Paul Max Maier','N:Maier;Paul;Max;;','SORT-STRING:Paul Max Maier'])
];
const sortOriginals = JSON.stringify(sortCards);
const sortDraft = V.createMergeDraft(sortCards);
const sortIndex = (d, i, name) => d[i].props.findIndex(p => p.name === name);
const sortValues = d => V.getValues(V.resolveInteractiveMerge(d).contact, 'SORT-STRING');
const sortChecks = d => d.map(c => c.props.filter(p => p.name === 'SORT-STRING').map(p => p.included));
eq('majority FN and linked sort string agree', sortValues(sortDraft), ['Paul Max Maier']);
eq('matching sort variants select together with name', sortChecks(sortDraft), [[false],[true],[true]]);
eq('redundant sort rows do not raise a disagreement',
  V.buildMergeRows(sortDraft).filter(r => r.name === 'SORT-STRING').map(r => V.mergeRowReview(sortDraft, r.indices)), ['same']);
V.setMergeFieldIncluded(sortDraft, 0, sortIndex(sortDraft,0,'FN'), true);
eq('choosing different FN switches sort string', sortValues(sortDraft), ['Paul Maier']);
eq('selecting name unchecks stale mirror', sortChecks(sortDraft), [[true],[false],[false]]);
const editSortName = (d, i, name, value) => {
  const j = sortIndex(d, i, name);
  d[i].props[j].value = value;
  V.synchronizeMergeSelection(d, i, j);
};
editSortName(sortDraft, 0, 'FN', 'Paul M. Maier');
eq('editing FN updates mirrored sort string', sortValues(sortDraft), ['Paul M. Maier']);
eq('serialized merge contains one updated sort string',
  V.getValues(V.parseVCF(V.serializeVCF([V.resolveInteractiveMerge(sortDraft).contact]))[0],'SORT-STRING'), ['Paul M. Maier']);
eq('original contacts remain unchanged', JSON.stringify(sortCards), sortOriginals);
eq('quick merge retains primary name and corresponding sort string',
  V.getValues(V.mergeContacts(sortCards),'SORT-STRING'), ['Paul Maier']);
const missingSort = V.createMergeDraft([
  compareCard(['FN:Paul Maier','SORT-STRING:Paul Maier']),
  compareCard(['FN:Paul Max Maier'])
]);
V.setMergeFieldIncluded(missingSort, 1, sortIndex(missingSort, 1, 'FN'), true);
eq('a stale mirror does not survive selecting a name without sort key', sortValues(missingSort), []);
const customSort = V.createMergeDraft([
  compareCard(['FN:Paul Maier','SORT-STRING:Maier, Paul']),
  compareCard(['FN:Paul Max Maier','SORT-STRING:Maier, Paul Max']),
  compareCard(['FN:Paul Max Maier','SORT-STRING:Paul Max Maier'])
]);
eq('independent sort key from chosen name source wins', sortValues(customSort), ['Maier, Paul Max']);
eq('independent sort keys are exclusive', sortChecks(customSort), [[false],[true],[false]]);
V.setMergeFieldIncluded(customSort, 0, sortIndex(customSort,0,'SORT-STRING'), true);
eq('manual sort key override retained', sortValues(customSort), ['Maier, Paul']);
editSortName(customSort, 0, 'SORT-STRING', 'Maier P.');
eq('editing sort key selects corrected custom value', sortValues(customSort), ['Maier P.']);
V.setMergeFieldIncluded(customSort, 0, sortIndex(customSort,0,'SORT-STRING'), false);
eq('sort key can be omitted', sortValues(customSort), []);
V.setMergeFieldIncluded(customSort, 1, sortIndex(customSort,1,'FN'), true);
eq('a name choice restores its corresponding custom sort key', sortValues(customSort), ['Maier, Paul Max']);
const independentSort = V.createMergeDraft([
  compareCard(['FN:Paul Maier']), compareCard(['FN:Paul Maier','SORT-STRING:Maier'])
]);
eq('only custom sort key is preserved', sortValues(independentSort), ['Maier']);
const nSort = V.createMergeDraft([
  compareCard(['N:Maier;Paul;;;','SORT-STRING:Paul Maier'])
]);
eq('sort string can mirror generated FN when FN is missing', sortValues(nSort), ['Paul Maier']);
editSortName(nSort, 0, 'N', 'Maier;Paul;Max;;');
eq('editing N updates mirror of generated FN', sortValues(nSort), ['Paul Max Maier']);
editSortName(nSort, 0, 'FN', 'P. M. Maier');
eq('supplied FN replaces generated name for its mirror', sortValues(nSort), ['P. M. Maier']);
const editedSort = V.createMergeDraft(sortCards);
editSortName(editedSort, 1, 'SORT-STRING', 'Maier, Paul Max');
eq('editing a redundant key to differ detaches it', sortValues(editedSort), ['Maier, Paul Max']);
eq('detached key remains reviewable', editedSort[1].props[sortIndex(editedSort,1,'SORT-STRING')].sortNameIndex, undefined);
const malformedSort = V.createMergeDraft([
  compareCard(['FN:Paul Maier','SORT-STRING:Paul Maier','SORT-STRING:Maier','SORT-STRING:Paul'])
]);
eq('multiple sort strings consolidate to one meaningful sort key', sortValues(malformedSort), ['Maier']);

ok('empty photo alone does not count towards multiple-photo notices', V.multiplePhotoContacts([labeledCard([
  'PHOTO;ENCODING=b;TYPE=PNG:', 'PHOTO;VALUE=URI:https://example.invalid/photo.png'])]) === 0);
ok('blank fields with just TYPE, formatting or preference params not CSV warnings',
  !V.csvOmitsLabelsOrPhotos([labeledCard(['TEL;TYPE=WORK;PREF=1:', 'PHOTO;ENCODING=b;TYPE=PNG:', 'item1.EMAIL:', 'item1.X-ABLABEL:Work'])]));
eq('explicit gender N/U and an identity without sex component are meaningful',
  V.getValues(V.mergeContacts([labeledCard(['GENDER:N','GENDER:U','GENDER:;Identity'])]),'GENDER'), ['N','U',';Identity']);
ok('structured list placeholders also considered empty',
  !V.hasPropertyValue({name:'ADR', value:',,;;;;;;', params:{}}));
ok('escaped punctuation in a structured field remains genuine content',
  V.hasPropertyValue({name:'ADR', value:'\\,;;;;;;', params:{}}));

console.log('== Photo handling ==');
// Two distinct, valid 1x1 PNG files (embedded fixtures, no network).
const pngA = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA1sAAAAASUVORK5CYII=';
const pngB = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNg+A8AAQUCAASpF3UAAAAASUVORK5CYII=';
const imageA = labeledCard(['PHOTO;ENCODING=b;TYPE=PNG:' + pngA]);
const imageB = V.parseVCF(['BEGIN:VCARD', 'VERSION:4.0', 'FN:Same Contact',
  'PHOTO:data:image/png;base64,' + pngA, 'PHOTO;VALUE=URI:https://example.invalid/picture?a=1,2;b=3',
  'PHOTO:data:image/png;base64,' + pngB, 'END:VCARD'].join('\r\n'))[0];
eq('vCard 4 data URI recognized as URI and not raw base64', V.getProps(imageB, 'PHOTO')[0].binary, false);
eq('local embedded photo produces safe data source', V.photoThumbnailSource(V.getProps(imageA, 'PHOTO')[0]), 'data:image/png;base64,' + pngA);
eq('remote photo URI never gets thumbnail source', V.photoThumbnailSource(V.getProps(imageB, 'PHOTO')[1]), null);
const svg = labeledCard(['PHOTO:data:image/svg+xml;base64,PHN2Zy8+']);
eq('SVG does not get thumbnail source', V.photoThumbnailSource(V.getProps(svg, 'PHOTO')[0]), null);
const untyped = labeledCard(['PHOTO;ENCODING=BASE64:' + pngA]);
eq('preview recognizes missing legacy photo type', V.photoThumbnailSource(V.getProps(untyped, 'PHOTO')[0]), 'data:image/png;base64,' + pngA);
const oldImage = V.parseVCF(['BEGIN:VCARD', 'VERSION:2.1', 'FN:Same Contact',
  'PHOTO;ENCODING=BASE64;TYPE=PNG:', pngA.slice(0, 40), pngA.slice(40),
  'TEL:123456789', 'END:VCARD'].join('\r\n'))[0];
eq('unindented base64 continuation reassembled', V.getValues(oldImage, 'PHOTO'), [pngA]);
eq('next field after unindented base64 not swallowed', V.contactPhones(oldImage), ['123456789']);
const photoDraft = V.createMergeDraft([imageA, imageB, oldImage]);
const photoResolved = V.resolveInteractiveMerge(photoDraft);
eq('cross-format identical photos deduplicated and distinct ones retained', V.getProps(photoResolved.contact, 'PHOTO').length, 3);
eq('quick merge retains both distinct image contents and URI', V.getProps(V.mergeContacts([imageA, imageB, oldImage]), 'PHOTO').length, 3);
const uriPhoto = photoResolved.entries.find(e => e.prop.name === 'PHOTO' && e.prop.value.startsWith('https:'));
const requestedFirst = uriPhoto.cardIndex + ':' + uriPhoto.propIndex;
const orderedPhoto = V.resolveInteractiveMerge(photoDraft, null, requestedFirst);
eq('selected preferred image reference placed first', V.getValues(orderedPhoto.contact, 'PHOTO')[0],
  'https://example.invalid/picture?a=1,2;b=3');
const photoExport = V.parseVCF(V.serializeVCF([orderedPhoto.contact]))[0];
eq('photo order and URI punctuation survive export', V.getValues(photoExport, 'PHOTO'),
  ['https://example.invalid/picture?a=1,2;b=3', pngA, pngB]);
eq('data URI exported as vCard 3 inline base64', V.getProps(photoExport, 'PHOTO')[2].params.ENCODING, ['b']);
eq('second distinct photo retains media type', V.getProps(photoExport, 'PHOTO')[2].params.TYPE, ['PNG']);
photoDraft[1].props.find(p => p.name === 'PHOTO' && p.value.endsWith(pngB)).included = false;
eq('unchecking a photo omits its payload', V.getProps(V.resolveInteractiveMerge(photoDraft).contact, 'PHOTO').length, 2);
const photoEdit = V.createEditDraft(imageB);
const photoEditIndex = photoEdit.props.findIndex(p => p.name === 'PHOTO' && p.value.endsWith(pngB));
eq('ordinary editor can reorder retained photos', V.getValues({props: V.editDraftProps(photoEdit, '0:' + photoEditIndex)}, 'PHOTO')[0],
  'data:image/png;base64,' + pngB);
const imageMeta = labeledCard(['PHOTO;ENCODING=b;TYPE=PNG;X-CROP=one:' + pngA, 'PHOTO;ENCODING=b;TYPE=PNG;X-CROP=two:' + pngA]);
eq('same photo with conflicting metadata not silently collapsed', V.getProps(V.mergeContacts([imageMeta, imageA]), 'PHOTO').length, 3);
eq('same decoded bytes with differing base64 spacing/padding deduplicated',
  V.getProps(V.mergeContacts([imageA, labeledCard(['PHOTO;ENCODING=b;TYPE=PNG:' + pngA.replace(/=+$/, '')])]), 'PHOTO').length, 1);

console.log('== Targeted compatibility notices ==');
ok('different explicit names are left for interactive review', V.hasNameConflict([interactiveA, interactiveB]));
ok('same names with different capitalization and empty N components do not block auto merge',
  !V.hasNameConflict([labeledCard(['N:Contact;Same']), labeledCard(['N:CONTACT;SAME;;;'])]));
ok('different structured names with same FN left for review',
  V.hasNameConflict([labeledCard(['N:Contact;Same;;;']), labeledCard(['N:Contact;Different;;;'])]));
ok('high confidence but conflicting labels and phone extensions not eligible', !V.canAutoMergeGroup(V.findDuplicateGroups([labelA, labelB])[0]));
ok('safe high confidence group eligible', V.canAutoMergeGroup(V.findDuplicateGroups([
  labeledCard(['EMAIL;TYPE=WORK:safe@example.net']), labeledCard(['EMAIL;TYPE=PREF:safe@example.net'])
])[0]));
ok('high confidence but conflicting names excluded', !V.canAutoMergeGroup({confidence:'high', autoMergeSafe:true, contacts:[interactiveA, interactiveB]}));
ok('low confidence group never auto merged', !V.canAutoMergeGroup({confidence:'low', contacts:[labelA, labelB]}));
const technical = labeledCard(['REV:20200101T000000Z', 'PRODID:app-one', 'UID:123']);
const technical2 = labeledCard(['REV:20220101T000000Z', 'PRODID:app-two', 'UID:456']);
ok('technical metadata differences do not trigger name review', !V.hasNameConflict([technical, technical2]));
eq('multiple photos notice counts only active contacts', V.multiplePhotoContacts([imageA, imageB, Object.assign({}, imageB, {trashed:true})]), 1);
ok('CSV limitation notice when labels or photos exist', V.csvOmitsLabelsOrPhotos([labelA]) && V.csvOmitsLabelsOrPhotos([imageA]));
ok('no CSV limitations notice for technical metadata alone', !V.csvOmitsLabelsOrPhotos([technical]));
ok('no CSV notice for trashed cards', !V.csvOmitsLabelsOrPhotos([Object.assign({}, imageA, {trashed:true})]));

console.log('== Merge recommendation ==');
{
  const review = (first, second) => V.mergeNeedsReview([labeledCard(first), labeledCard(second)]);
  ok('identical contact fields need no interactive review', !review(['EMAIL:mail@example.org'], ['EMAIL:mail@example.org']));
  ok('fields missing from one card do not require review', !review(['EMAIL:mail@example.org','NOTE:Only available here'], ['EMAIL:mail@example.org']));
  ok('blank NOTE and populated NOTE do not conflict', !review(['NOTE:'], ['NOTE:Actual note']));
  ok('effectively empty HTML note does not conflict with meaningful note',
    !review(['X-ALT-NOTE;FMTTYPE=text/html:<html><body><div>&nbsp;</div></body></html>'],
      ['X-ALT-NOTE;FMTTYPE=text/html:<html><body><div>Useful text</div></body></html>']));
  ok('different emails require interactive review', review(['EMAIL:old@example.org'], ['EMAIL:new@example.org']));
  ok('different phone values require interactive review', review(['TEL:+4912345678'], ['TEL:+4912345679']));
  ok('different postal addresses require interactive review', review(['ADR:;;Old Street;City;;;DE'], ['ADR:;;New Street;City;;;DE']));
  ok('different notes require interactive review', review(['NOTE:Old note'], ['NOTE:New note']));
  ok('different organization values require interactive review', review(['ORG:Old organization'], ['ORG:New organization']));
  ok('different photo references require interactive review',
    review(['PHOTO;VALUE=URI:https://example.invalid/a.png'], ['PHOTO;VALUE=URI:https://example.invalid/b.png']));
  ok('equivalent phone and email formatting is unproblematic',
    !review(['TEL;TYPE=HOME:0123 45678','EMAIL;TYPE=HOME:Mail@Example.org'],
      ['TEL;TYPE=WORK:+49 12345678','EMAIL;TYPE=PREF:mail@example.org']));
  ok('compatible supplemental and TYPE parameters are unproblematic',
    !review(['EMAIL;TYPE=WORK:mail@example.org'], ['EMAIL;TYPE=PREF;X-CN=Office:MAIL@example.org']));
  ok('conflicting supplemental parameters require review',
    review(['EMAIL;PREF=1:mail@example.org'], ['EMAIL;PREF=2:mail@example.org']));
  ok('TECHNICAL and encoding metadata do not require review',
    !review(['UID:first','REV:20200101T000000Z','NOTE;CHARSET=UTF-8:Actual note','SORT-STRING:Same Contact'],
      ['UID:second','REV:20210101T000000Z','NOTE:Actual note','SORT-STRING:Same Contact']));
  ok('whitespace-only differences need no review', !review(['NOTE:Actual   note'], ['NOTE:Actual note']));
  ok('matching values in a different order need no review',
    !review(['EMAIL:one@example.org','EMAIL:two@example.org'], ['EMAIL:two@example.org','EMAIL:one@example.org']));
  ok('additional field of same kind with no competing counterpart needs no review',
    !review(['EMAIL:one@example.org','EMAIL:two@example.org'], ['EMAIL:one@example.org']));
  ok('distinct sort keys require review', review(['SORT-STRING:Contact First'], ['SORT-STRING:Contact Second']));
  ok('different structured names need review', review(['N:Contact;Same;;;'], ['N:Contact;Other;;;']));
  ok('cross-format conflicting name fields need review',
    V.mergeNeedsReview([mk('Paul Maier',[],[]), V.parseVCF('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Muller;Claire;;;\r\nEND:VCARD')[0]]));
  ok('incompatible repeated metadata variants require review even if rows agree',
    review(['EMAIL;PREF=1:mail@example.org','EMAIL;PREF=2:mail@example.org'],
      ['EMAIL;PREF=1:mail@example.org','EMAIL;PREF=2:mail@example.org']));
  const first = labeledCard(['EMAIL:group@example.org','TEL;TYPE=HOME:+49 12345678']);
  const second = labeledCard(['EMAIL:group@example.org','TEL;TYPE=WORK:0123 45678']);
  const third = labeledCard(['EMAIL:group@example.org','TEL:+49 12345679']);
  const snapshot = JSON.stringify([first,second,third]);
  ok('full group has a conflict', V.mergeNeedsReview([first,second,third]));
  ok('selected subset can be merged without review', !V.mergeNeedsReview([first,second]));
  ok('recommending a merge does not edit originals', JSON.stringify([first,second,third]) === snapshot);
}

console.log('== Stable merge column ordering ==');
const sourceCards = [
  Object.assign({}, alignedA, {id:'c10', sourceFiles:['phone.vcf']}),
  Object.assign({}, alignedB, {id:'c2', sourceFiles:['cloud.vcf']}),
  Object.assign({}, alignedC, {id:'c3', sourceFiles:['current.vcf']}),
  Object.assign({}, alignedA, {id:'c4', sourceFiles:['phone.vcf']}),
  Object.assign({}, alignedB, {id:'c5', sourceFiles:[]}),
  Object.assign({}, alignedC, {id:'c6', sourceFiles:['phone.vcf', 'cloud.vcf']})
];
const columnIds = list => {
  const d = V.createMergeDraft(list);
  return V.mergeColumnOrder(d).map(i => d[i].id);
};
eq('known source filename order, stable same-source tie and unknown last', columnIds(sourceCards),
  ['c2','c6','c3','c4','c10','c5']);
eq('changing primary and input order cannot change displayed source order',
  columnIds(sourceCards.slice().reverse()), columnIds(sourceCards));
eq('only present sources shown in the same relative order',
  columnIds([sourceCards[0],sourceCards[2],sourceCards[4]]), ['c3','c10','c5']);
const originalSourceDraft = V.createMergeDraft(sourceCards.slice(0, 3));
V.mergeColumnOrder(originalSourceDraft);
eq('column sorting never mutates primary-ordered draft', originalSourceDraft.map(c=>c.id), ['c10','c2','c3']);
const equalCounts = V.createMergeDraft(sourceCards.slice(0, 2));
V.mergeColumnOrder(equalCounts);
eq('primary breaks tied names independent of source display order',
  V.getValues(V.resolveInteractiveMerge(equalCounts).contact, 'FN'), ['Old Name']);

console.log('== Explicit HTML notes ==');
const exchangeBlank = '<html>\n<head>\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8">\n' +
  '<meta name="Generator" content="Microsoft Exchange Server">\n<!-- converted from rtf -->\n' +
  '<style><!-- .EmailQuote { margin-left: 1pt; padding-left: 4pt; border-left: #800000 2px solid; } --></style>\n' +
  '</head><body><font face="Calibri" size="2"><span style="font-size:11pt;"><div>&nbsp;</div>' +
  '<div>&nbsp;</div></span></font></body></html>';
const htmlCard = compareCard(['FN:HTML Example', 'X-ALT-NOTE;FMTTYPE=text/html:' + V.escapeText(exchangeBlank),
  'X-ALT-NOTE;FMTTYPE=text/html:<div>Important note</div>', 'NOTE:<div>&nbsp;</div>',
  'X-UNKNOWN;FMTTYPE=text/html:<div>&nbsp;</div>']);
const draftHTML = V.createMergeDraft([htmlCard, htmlCard]);
const blankHTMLIndex = draftHTML[0].props.findIndex(p => p.name === 'X-ALT-NOTE' && p.value === exchangeBlank);
ok('Exchange boilerplate recognized as blank HTML', V.isEmptyHTMLNote(draftHTML[0].props[blankHTMLIndex]));
ok('blank note is initially unchecked in every card', draftHTML.every(c => !c.props[blankHTMLIndex].included));
eq('empty note has concise omission status', V.resolveInteractiveMerge(draftHTML).statuses[0][blankHTMLIndex], 'merge_empty_html');
eq('meaningful HTML notes retained in quick merge', V.getValues(V.mergeContacts([htmlCard, htmlCard]), 'X-ALT-NOTE'), ['<div>Important note</div>']);
eq('meaningful HTML notes retained in interactive merge', V.getValues(V.resolveInteractiveMerge(draftHTML).contact, 'X-ALT-NOTE'), ['<div>Important note</div>']);
eq('non-HTML-marked notes preserved', V.getValues(V.resolveInteractiveMerge(draftHTML).contact, 'NOTE'), ['<div>&nbsp;</div>']);
eq('unrecognized extensions preserved', V.getValues(V.resolveInteractiveMerge(draftHTML).contact, 'X-UNKNOWN'), ['<div>&nbsp;</div>']);
V.setMergeFieldIncluded(draftHTML, 0, blankHTMLIndex, true);
ok('user can override omission of blank HTML in all matching cards', draftHTML.every(c => c.props[blankHTMLIndex].included));
eq('blank note still present in merged output when explicitly checked',
  V.getValues(V.resolveInteractiveMerge(draftHTML).contact, 'X-ALT-NOTE'), [exchangeBlank, '<div>Important note</div>']);
eq('unmerged originals retain extension data', V.getValues(V.parseVCF(V.serializeVCF([htmlCard]))[0], 'X-ALT-NOTE'),
  [exchangeBlank, '<div>Important note</div>']);
for (const blank of ['<div>&#160;&#xA0; &nbsp;<br /></div>', '<HTML><BODY><P>\u00a0</P></BODY></HTML>', '<p title="attribute > here"></p>']) {
  ok('empty HTML wrapper: ' + blank, V.isEmptyHTMLNote({name:'NOTE', params:{MEDIATYPE:['TEXT/HTML']}, value:blank}));
}
for (const meaningful of ['<img src="https://invalid/image.png">', '<a href="x">&nbsp;</a>', '<svg></svg>',
  '<div style="background-image:url(image.png)"></div>', '<style>p:before{content: "A"}</style><p></p>', '<p>&amp;</p>', '<div>text</div>',
  '<div', '<custom/>' ]) {
  ok('uncertain or meaningful HTML preserved: ' + meaningful, !V.isEmptyHTMLNote({name:'X-ALT-NOTE', params:{FMTTYPE:['text/html']}, value:meaningful}));
}
ok('conflicting explicit format parameters preserved', !V.isEmptyHTMLNote({name:'NOTE', params:{FMTTYPE:['text/html'], MEDIATYPE:['text/plain']}, value:'<p></p>'}));
ok('binary HTML extension preserved', !V.isEmptyHTMLNote({name:'NOTE', params:{FMTTYPE:['text/html']}, value:'', binary:true}));

console.log('== Unsaved draft detection ==');
const dirtyDraft = V.createMergeDraft([imageA, imageB]);
const excludedTypes = new Map();
const snap = () => V.editorSnapshot(dirtyDraft, excludedTypes, null, 'merge');
const initial = snap();
eq('new merge draft is clean', snap(), initial);
const dirtyIndex = dirtyDraft[0].props.findIndex(p => p.name === 'FN');
const initialName = dirtyDraft[0].props[dirtyIndex].value;
dirtyDraft[0].props[dirtyIndex].value = 'Edited';
ok('name text edit makes draft dirty', snap() !== initial);
dirtyDraft[0].props[dirtyIndex].value = initialName;
eq('restoring edited text makes draft clean again', snap(), initial);
const firstPhoto = V.resolveInteractiveMerge(dirtyDraft).entries.find(e => e.prop.name === 'PHOTO');
const photos = V.resolveInteractiveMerge(dirtyDraft).entries.filter(e => e.prop.name === 'PHOTO');
eq('choosing original first photo is not an edit', V.editorSnapshot(dirtyDraft, excludedTypes, firstPhoto.cardIndex + ':' + firstPhoto.propIndex, 'merge'), initial);
ok('choosing a different first photo is an edit', V.editorSnapshot(dirtyDraft, excludedTypes, photos[1].cardIndex + ':' + photos[1].propIndex, 'merge') !== initial);
V.setMergeFieldIncluded(dirtyDraft, firstPhoto.cardIndex, firstPhoto.propIndex, false);
ok('linked deselection is an edit', snap() !== initial);
V.setMergeFieldIncluded(dirtyDraft, firstPhoto.cardIndex, firstPhoto.propIndex, true);
eq('reversing linked deselection is clean again', snap(), initial);
excludedTypes.set('0:1|1:2', new Set(['HOME']));
ok('excluded consolidated TYPE label counts as edit', snap() !== initial);
excludedTypes.get('0:1|1:2').clear();
eq('restoring label choice makes draft clean again', snap(), initial);
const ordinaryDraft = [V.createEditDraft(imageA)];
const ordinaryInitial = V.editorSnapshot(ordinaryDraft, new Map(), null, 'edit');
ordinaryDraft[0].props.push({group:null,name:'NOTE',params:{},value:'',binary:false,included:true});
ok('new field in ordinary editor counts as edit', V.editorSnapshot(ordinaryDraft, new Map(), null, 'edit') !== ordinaryInitial);

console.log('== Serialisering ==');
const out = V.serializeVCF([m, b]);
ok('innehåller BEGIN/END', out.indexOf('BEGIN:VCARD') !== -1 && out.indexOf('END:VCARD') !== -1);
ok('har VERSION:3.0', out.indexOf('VERSION:3.0') !== -1);
ok('CRLF-radbrytningar', out.indexOf('\r\n') !== -1);
const reparsed = V.parseVCF(out);
eq('roundtrip: antal kontakter', reparsed.length, 2);
eq('roundtrip: namn', V.contactName(reparsed[0]), 'Anna Andersson');
eq('roundtrip: telefoner', V.contactPhones(reparsed[0]).length, 1);
eq('roundtrip: syntetiserat N', V.getValues(reparsed[0], 'N')[0], 'Andersson;Anna;;;');

console.log('== Serialisering: strukturerade fält, vikning, specialtecken ==');
const out1 = V.serializeVCF([cards1[0]]);
const rep1 = V.parseVCF(out1);
eq('roundtrip: org strukturerat', V.contactOrg(rep1[0]), 'Acme AB, Utveckling');
eq('roundtrip: ADR-komponenter', V.getValues(rep1[0], 'ADR')[0], ';;Storgatan 1;Borås;;411 00;Sverige');
eq('roundtrip: N', V.getValues(rep1[0], 'N')[0], 'Andersson;Anna;;;');
eq('roundtrip: NOTE vikning', V.getValues(rep1[0], 'NOTE')[0], 'Första raden fortsätter här');

const nlCard = V.parseVCF('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Erik\r\nNOTE:Raden ett\\nRaden två\r\nEND:VCARD')[0];
eq('escaped newline parsas', V.contactNote(nlCard), 'Raden ett\nRaden två');
const outNl = V.serializeVCF([nlCard]);
ok('notering escapas vid export', outNl.indexOf('NOTE:Raden ett\\nRaden två') !== -1, outNl.match(/NOTE:[^\r\n]*/));
eq('notering roundtrip', V.contactNote(V.parseVCF(outNl)[0]), 'Raden ett\nRaden två');

const longName = 'Detta Är Ett Mycket Långt Kontaktnamn Som Absolut Måste Vikas Över Flera Rader För Att Följa Vcard Standarden Korrekt';
const longCard = mk(longName, ['0701234567'], ['x@y.se']);
const outLong = V.serializeVCF([longCard]);
ok('vikta rader börjar med mellanslag', outLong.split('\r\n').some(l => l.charAt(0) === ' '));
const reparsedLong = V.parseVCF(outLong);
eq('vikning roundtrip namn', V.contactName(reparsedLong[0]), longName);

const trashed = V.parseVCF(vcf1)[0];
trashed.trashed = true;
const outTrash = V.serializeVCF([trashed, b]);
eq('papperskorg exporteras inte', V.parseVCF(outTrash).length, 1);

console.log('== CSV ==');
V.setLang('sv');
const csv = V.serializeCSV([cards1[0], b]);
const csvLines = csv.split('\r\n');
eq('csv rubrikrad (sv)', csvLines[0], 'Namn,Förnamn,Efternamn,Telefon,E-post,Organisation,Anteckning');
eq('csv antal rader', csvLines.filter(Boolean).length, 3);
ok('csv citerar fält med komma', csv.indexOf('"Acme AB, Utveckling"') !== -1, csvLines[1]);
ok('csv förnamn/efternamn', csvLines[1].split(',')[1] === 'Anna' && csvLines[1].split(',')[2] === 'Andersson', csvLines[1]);

console.log('== Flerspråkighet (i18n) ==');
V.setLang('en');
eq('språk sätts till en', V.getLang(), 'en');
const gEn = V.findDuplicateGroups(contacts);
ok('engelska orsaker', gEn[0].reasons.some(r => r === 'same phone number') && gEn[0].reasons.some(r => r === 'same email'), gEn[0].reasons.join('|'));
const csvEn = V.serializeCSV([b]).split('\r\n');
eq('csv rubrikrad (en)', csvEn[0], 'Name,First name,Last name,Phone,Email,Organization,Note');
eq('engelsk titel-sträng', V.t('doc_title'), 'VCF Cleaner – tidy up and merge contacts (local)');
eq('engelsk parameteriserad sträng', V.t('stats', 5, 2, 1), '5 contacts · 2 duplicate suggestions · 1 in trash');
V.setLang('sv');
eq('tillbaka till svenska', V.t('doc_title'), 'VCF-rensare – städa och slå ihop kontakter (lokalt)');
eq('parameteriserad sträng (sv)', V.t('toast_loaded', 3, 10), '3 kontakter inlästa (10 totalt).');
const gSv = V.findDuplicateGroups(contacts);
ok('svenska orsaker', gSv[0].reasons.some(r => r === 'samma telefonnummer'), gSv[0].reasons.join('|'));
ok('ordlistor har samma nycklar', JSON.stringify(Object.keys(V.I18N.sv).sort()) === JSON.stringify(Object.keys(V.I18N.en).sort()),
  'nycklar skiljer sig mellan sv och en');

console.log('== Edge cases ==');
eq('tom fil ger inga kort', V.parseVCF('').length, 0);
eq('trasig fil ger inga kort', V.parseVCF('BEGIN:VCARD\r\n').length, 0);
const onlyBegin = V.parseVCF('BEGIN:VCARD\r\nFN:X\r\n');
eq('ofullständigt kort kastas', onlyBegin.length, 0);
const special = mk('O\'Brien, Jr.; Test\\\\Namn', ['0701234567'], ['a@b.se']);
eq('indata: \\\\ avkodas till backslash', V.contactName(special), 'O\'Brien, Jr.; Test\\Namn');
const outSpec = V.serializeVCF([special]);
const repSpec = V.parseVCF(outSpec);
eq('specialtecken roundtrip', V.contactName(repSpec[0]), 'O\'Brien, Jr.; Test\\Namn');

const semi = mk('Komma, Efternamn; Extra', ['0701234567'], ['a@b.se']);
eq('semikolon i FN roundtrip', V.contactName(V.parseVCF(V.serializeVCF([semi]))[0]), 'Komma, Efternamn; Extra');
const many = [];
for (let i = 0; i < 500; i++) many.push(mk('Person ' + i, ['07012345' + String(i % 100).padStart(2, '0')], ['p' + i + '@x.se']));
const t0 = Date.now();
const gMany = V.findDuplicateGroups(many);
const dt = Date.now() - t0;
ok('500 kontakter: grupper hittas på rimlig tid (' + dt + ' ms)', dt < 5000);
eq('rätt antal dubblettgrupper vid 500 kontakter', gMany.length, 100);

{
console.log('== Incremental duplicate updates ==');
// The old full search is intentionally retained as an independent oracle
// for the graph construction and all-pairs scoring on each test step.
const groupSignature = groups => groups.map(g => ({
  ids: g.contacts.map(c => c.id), confidence: g.confidence,
  reasons: g.reasons, autoMergeSafe: g.autoMergeSafe,
  eligible: V.canAutoMergeGroup(g)
}));
function checkIndex(label, cards, previous, config) {
  const index = V.buildDuplicateIndex(cards, previous, config);
  eq(label + ': same groups, order, confidence, reasons and safety as fresh scan',
    groupSignature(index.groups), groupSignature(V.findDuplicateGroups(cards, config)));
  return index;
}
const uniqueCards = Array.from({length:120}, (_, i) => mk('', [], ['person-' + i + '@example.test']));
const mergeLeft = mk('Merge Pair', [], ['shared@example.test']);
const mergeRight = mk('Merge Pair', [], ['shared@example.test']);
let active = [...uniqueCards, mergeLeft, mergeRight];
let index = checkIndex('initial search', active);
eq('initial load compares every pair exactly once in a simple list', index.comparisons, active.length * (active.length - 1) / 2);
eq('cache holds only in-group pairs, not all unrelated pairs', index.pairs.size, 1);
const newMerged = Object.assign(V.mergeContacts([mergeLeft, mergeRight]), {id:'merged-test'});
active = [...uniqueCards, newMerged];
index = checkIndex('interactive merge replaces two originals with new card', active, index);
eq('merge compares only the new contact against remaining contacts', index.comparisons, 120);
eq('obsolete edges removed after merging', index.pairs.size, 0);
newMerged.props.push({name:'NOTE',value:'Edited note',params:{},group:null,binary:false});
index = checkIndex('in-place note edit', active, index);
eq('irrelevant edit requires no pair comparisons', index.comparisons, 0);
const firstEmail = uniqueCards[0].props.find(p => p.name === 'EMAIL').value;
newMerged.props.find(p => p.name === 'EMAIL').value = firstEmail.toUpperCase();
index = checkIndex('editing email creates new duplicate', active, index);
eq('new duplicate found after editing', index.groups.length, 1);
eq('only changed contact compared after email edit', index.comparisons, 120);
newMerged.props.find(p => p.name === 'EMAIL').value = firstEmail;
index = checkIndex('equivalent normalized edit', active, index);
eq('formatting-only email edit requires no pair comparisons', index.comparisons, 0);
active = active.map(c => c.id === newMerged.id ? {...c, sourceFiles:['different.vcf']} : c);
index = checkIndex('replacement object with same comparison fields', active, index);
ok('group references updated card object', index.groups[0].contacts.includes(active[active.length-1]));
eq('replacing nonmatching metadata requires no comparison', index.comparisons, 0);
index = checkIndex('language-independent cached reasons', active, index);
V.setLang('en');
index = checkIndex('language switch', active, index);
eq('language switch needs no comparisons', index.comparisons, 0);
ok('cached reasons translated in current language', index.groups[0].reasons.includes(V.t('reason_email')));
V.setLang('sv');
index = checkIndex('config change forces full scan', active, index, V.resolveDuplicateConfig({scores:{emailExact:0}}));
eq('changed scoring removed duplicate suggestion', index.groups.length, 0);

// Transitive groups split on removal of their only linking card; restoring
// it or editing another card to bridge distinct groups must join them again.
const chainA = mk('Alpha', [], ['one@x.test']);
const chainB = mk('Beta', [], ['one@x.test','two@x.test']);
const chainC = mk('Gamma', [], ['two@x.test']);
const chainD = mk('Delta', [], ['three@x.test']);
const chainE = mk('Epsilon', [], ['three@x.test']);
const chain = [chainA,chainB,chainC,chainD,chainE];
let graph = checkIndex('transitive group and separate pair', chain);
eq('two separate components', graph.groups.length, 2);
chainB.trashed = true;
graph = checkIndex('trashing bridge splits component', chain, graph);
eq('only untouched group remains', graph.groups.length, 1);
eq('deletion without phone ambiguity needs no pair scoring', graph.comparisons, 0);
chainB.trashed = false;
graph = checkIndex('restoring bridge', chain, graph);
eq('restored bridge rejoins component', graph.groups.length, 2);
chainC.props.push({name:'EMAIL',value:'three@x.test',params:{},group:null,binary:false});
graph = checkIndex('edit joins two previously distinct groups', chain, graph);
eq('all contacts now connected', graph.groups[0].contacts.length, 5);
graph = checkIndex('permanent bridge deletion', chain.filter(c => c !== chainC), graph);
eq('deletion separates the two groups', graph.groups.length, 2);

// Global context changes can affect *unchanged* national-number contacts.
const domestic = mk('Alpha', ['0123456789'], []);
const german = mk('Beta', ['+49123456789'], []);
const british = mk('Gamma', ['+44123456789'], []);
let phones = checkIndex('initial unique national anchor', [domestic,german]);
eq('national and international match', phones.groups.length, 1);
phones = checkIndex('additional import makes old number ambiguous', [domestic,german,british], phones);
eq('previous match disappears without editing either old card', phones.groups.length, 0);
british.trashed = true;
phones = checkIndex('trashing international anchor resolves ambiguity', [domestic,german,british], phones);
eq('old match reappears', phones.groups.length, 1);
british.trashed = false;
phones = checkIndex('restoring anchor invalidates old match again', [domestic,german,british], phones);
eq('restoration introduces ambiguity', phones.groups.length, 0);
british.props.find(p => p.name === 'TEL').value = '+44123456780';
phones = checkIndex('editing anchor resolves ambiguity', [domestic,german,british], phones);
eq('edit restores national match', phones.groups.length, 1);
phones = checkIndex('quick merge retains primary ID with changed phone values',
  [V.mergeContacts([domestic,german]),british], phones);
eq('merged-away group disappears', phones.groups.length, 0);
checkIndex('no stable ID fallback', [{props:chainA.props},{props:chainB.props}], phones);
checkIndex('duplicate ID fallback', [chainA,chainA], phones);

// Deterministic sequence mixing ordinary edits, trash/restore, additions
// and removals, with both phone and email edges and overlapping names/orgs.
let seed = 120997;
const random = n => { seed = (Math.imul(seed,1664525) + 1013904223) >>> 0; return seed % n; };
const randomCard = () => mk(['Anna Svensson','Anni Svensson','Peter Bauer','Paul Maier',''][random(5)],
  [['0123456789'],['+49123456789'],['+44123456789'],['0701112233'],[]][random(5)],
  random(3) ? ['address' + random(8) + '@x.test'] : [],
  ['Muster Maschinenbau','Muster Maschinenbaus','Example',''][random(4)]);
let sample = Array.from({length:20}, randomCard);
let sampleIndex = checkIndex('mixed fixture initial scan', sample);
for (let step = 0; step < 40; step++) {
  const at = random(sample.length), choice = random(5);
  if (choice === 0) sample.push(randomCard());
  else if (choice === 1 && sample.length > 1) sample.splice(at, 1);
  else if (choice === 2) sample[at].trashed = !sample[at].trashed;
  else if (choice === 3) sample[at].props = randomCard().props;
  else sample.reverse();
  sampleIndex = checkIndex('mixed update ' + step, sample, sampleIndex);
}

}

async function testFileImportLifecycle() {
  console.log('== Loading and queued imports ==');
  const stages = [], paints = [], read = [], errors = [], results = [];
  const file = (name, contents, fail = false) => ({
    name, async text() {
      read.push(name);
      if (fail) throw new Error('test read failure');
      return contents;
    }
  });
  const flushTasks = () => new Promise(resolve => setImmediate(resolve));
  const importer = V.createFileImporter({
    setStage: stage => stages.push(stage),
    waitForPaint: () => new Promise(resolve => paints.push(resolve)),
    onReadError: f => errors.push(f.name),
    finish: all => results.push({ all, stage: stages[stages.length - 1] })
  });
  await importer([]);
  eq('no loading state on empty file selection', stages, []);
  const files = [file('first.vcf', vcf1)];
  const first = importer(files);
  files.length = 0;
  eq('loading stage set synchronously before reading files', stages, ['import_reading']);
  eq('no file read before the first paint', read, []);
  const queued = importer([file('broken.vcf', '', true)]);
  ok('concurrent file selection shares loading lifecycle', queued === first);
  paints.shift()();
  await flushTasks();
  eq('snapshotted FileList and queued file processed in order', read, ['first.vcf', 'broken.vcf']);
  eq('read failure reported without aborting import', errors, ['broken.vcf']);
  eq('duplicate detection stage appears before rendering', stages, ['import_reading', 'import_checking']);
  eq('no final contact list before checking stage paints', results.length, 0);
  const late = importer([file('added.vcf', 'BEGIN:VCARD\r\nFN:Later Contact\r\nEND:VCARD')]);
  ok('file dropped during checking joins same import', late === first);
  paints.shift()();
  await flushTasks();
  eq('checking remains visible until all queued files parsed', stages,
    ['import_reading', 'import_checking', 'import_reading', 'import_checking']);
  paints.shift()();
  await first;
  eq('one final commit before hiding loading state', results.map(r => [r.all.length, r.stage]), [[4, 'import_checking']]);
  eq('each imported contact retains its source filename', results[0].all.map(c => c.sourceFiles), [
    ['first.vcf'], ['first.vcf'], ['first.vcf'], ['added.vcf']]);
  eq('indicator clears after rendering', stages[stages.length - 1], null);
  const empty = importer([file('empty.vcf', 'not a vcard')]);
  paints.shift()();
  await empty;
  eq('empty import clears loader without checking duplicates', stages.slice(-2), ['import_reading', null]);
  eq('empty import finishes with no contacts', results[1].all, []);
  const unreadable = importer([file('unreadable.vcf', '', true)]);
  paints.shift()();
  await unreadable;
  eq('all-read-failure path also clears loading', stages.slice(-2), ['import_reading', null]);
  eq('failed file reported', errors, ['broken.vcf', 'unreadable.vcf']);

  const failureStages = [];
  let shouldFail = true;
  const failingImporter = V.createFileImporter({
    setStage: stage => failureStages.push(stage),
    waitForPaint: () => Promise.resolve(),
    onReadError: () => {},
    finish: () => { if (shouldFail) throw new Error('simulated rendering error'); }
  });
  let rejected = false;
  try { await failingImporter([file('valid.vcf', vcf1)]); } catch (e) { rejected = true; }
  ok('unexpected rendering failure propagated for UI notification', rejected);
  eq('loader cleared even after rendering error', failureStages, ['import_reading', 'import_checking', null]);
  shouldFail = false;
  await failingImporter([file('retry.vcf', vcf1)]);
  eq('next import can start after error', failureStages.slice(-3), ['import_reading', 'import_checking', null]);
}

const importTestTimeout = setTimeout(() => {
  console.error('Import lifecycle tests timed out');
  process.exit(1);
}, 5000);
testFileImportLifecycle().catch(error => {
  ok('file import lifecycle completed', false, error.stack);
}).finally(() => {
  clearTimeout(importTestTimeout);
  console.log('\n' + passed + ' godkända, ' + failed + ' misslyckade');
  process.exit(failed ? 1 : 0);
});
