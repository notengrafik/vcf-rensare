# VCF Cleaner / VCF-rensare

A standalone tool for cleaning up, editing and merging contacts in `.vcf` files (vCard 2.1 / 3.0 / 4.0). Open `vcf-rensare.html` in any browser – no installation, no dependencies, no connection needed. **All processing happens 100 % locally in the browser; no data leaves your computer.**

The tool is available in **Swedish** and **English**. The language is detected from the browser, or can be chosen with the switch in the header, via `?lang=sv` / `?lang=en`, or via the paths `/sv/` and `/en/`.

## Live demo (GitHub Pages)

Once this repository is merged to `main`, the tool is published automatically via GitHub Actions:

- English: `https://jfrenil.github.io/vcf-rensare/en/`
- Swedish: `https://jfrenil.github.io/vcf-rensare/sv/`

Everything still runs 100 % locally in the visitor's browser – the page only serves static files, no data is ever uploaded.

---

Ett fristående verktyg för att städa, redigera och slå ihop kontakter i `.vcf`-filer (vCard 2.1 / 3.0 / 4.0). Öppna `vcf-rensare.html` i valfri webbläsare – ingen installation, inga beroenden, ingen uppkoppling. **All bearbetning sker 100 % lokalt i webbläsaren; ingen data lämnar din dator.**

Verktyget finns på **svenska** och **engelska**. Språket väljs automatiskt från webbläsaren, eller via växlaren i sidhuvudet, `?lang=sv` / `?lang=en`, eller sökvägarna `/sv/` och `/en/`.

## Live-demo (GitHub Pages)

När repot mergas till `main` publiceras verktyget automatiskt via GitHub Actions:

- Engelska: `https://jfrenil.github.io/vcf-rensare/en/`
- Svenska: `https://jfrenil.github.io/vcf-rensare/sv/`

Allt körs fortfarande 100 % lokalt i besökarens webbläsare – sidan servar bara statiska filer, ingen data laddas någonsin upp.

## Användning / Usage

1. Öppna `vcf-rensare.html` i webbläsaren (dubbelklicka eller högerklicka → Öppna med).
2. Dra in en eller flera `.vcf`-filer (t.ex. gamla exporter från telefonen). En laddningsindikator visas medan filerna läses in och dubblettförslag beräknas.
3. Växla mellan flikarna:
   - **Kontakter** – sök, redigera, markera och flytta oönskade kontakter till papperskorgen.
   - **Föreslagna dubbletter** – grupperade förslag med säkerhetsnivå (Hög/Medel/Låg). Välj själv vilka kort som ska slås ihop och vilken som blir primär. Det finns även en knapp för att automatiskt slå ihop grupper med hög säkerhet, starka telefon-/e-postmatchningar mellan korten och utan fältkonflikter.
   - **Slå ihop markerade interaktivt** – jämför de markerade korten, redigera enskilda fält eller avmarkera föråldrade värden. Motsvarande fält visas på samma rad; identiska fält markeras tillsammans och utelämnade fält gråmarkeras. Vanligaste FN- och N-värden väljs, med det primära kortet som utslagsgivare. Hela exportresultatet kan visas vid behov. Alla ursprungliga kort hamnar oförändrade i papperskorgen.
   - **Papperskorg** – återställ eller radera permanent.
4. Exportera resultatet: **Ladda ner renad VCF** eller **Exportera CSV**.

## Interactive merge (English)

In **Suggested duplicates**, choose at least two cards and the primary card. Click **Merge selected interactively**. Compare the source filenames in sticky column headers, in consistent alphabetical filename order regardless of the primary card. Scroll the grid to keep the filenames visible. In the aligned grid, matching values appear on the same row even if the original field order differs. N, ADR and ORG are edited in compact, labeled component rows aligned across the cards. The keep checkbox still applies to the whole property. Existing comma-separated lists within N and ADR are displayed as separately editable lines, with literal punctuation and line breaks escaped automatically on export. Extended imported name/address components are preserved; use **+ Unit** to add another organization hierarchy level. Uncheck outdated values or edit text without replacing its parameters. Identical fields (including their labels and group associations) are checked or unchecked together, and omitted fields are shaded. Different labels remain individually selectable. For FN (formatted name) and N (structured name), the most frequent identical nonempty field across the selected cards is chosen independently, counting each card once; ties prefer the primary card. Selecting or editing another name replaces that choice. Unchecking the selected name chooses the next candidate, or generates a name from the other name field when possible. UID automatically selects the first usable value in primary-first order and does not require review. UID rows are hidden in the default focused view, but are available under **Show all fields**. Identical UID fields toggle together; selecting a different UID replaces the previous choice, and unchecking the selected UID omits it entirely. A SORT-STRING that exactly repeats its source FN (or its generated FN if only N is present) is linked to that name. It follows name corrections and selection changes and is hidden in the focused view. Distinct sort keys remain reviewable even if present only once: prefer an independent key from the selected name’s source, otherwise a matching mirror or another independent key. Only one sort key is retained; a name change recalculates the automatic sort selection, and a distinct key can be selected or edited manually. Quick merge keeps the primary-name policy. Expand **All fields to be exported** to inspect the actual consolidated fields, generated names and metadata. For equivalent phone numbers, email addresses and structured addresses, one field is retained and standard TYPE labels from all included copies are combined. Supplemental parameters (X-CN, CN, LABEL and PREF) on equivalent nonempty values are also combined if all supplied values for each parameter agree and the remaining metadata and group associations match; a missing supplemental parameter is not a competing choice. Such additional parameters have their own checkboxes in the consolidated field summary, independent of TYPE labels. Conflicting or otherwise incompatible non-TYPE parameters and associated custom labels form metadata variants: the default is the variant found in the most selected cards (each card counts once), then the variant with more nonempty parameter names or associated labels, then the primary card. Quick and automatic merges use the same default. In the interactive comparison, **Use metadata** selects a single variant; identical metadata variants across cards share this choice. The separate keep checkboxes control source contributions, and consolidated TYPE labels can be removed independently. Grouped labels omitted with their owner or a different metadata choice are shown unchecked and disabled; their individual selection is restored if the associated information is retained again. **Omit all copies** excludes the entire equivalent value. Complex groups containing unrelated or multiple owner fields remain separate to avoid losing associations. National and international phone numbers are matched when a full national dialing form (including the country's trunk prefix, where appropriate) corresponds to exactly one explicit international number in the selected cards. The result retains an international spelling and combines compatible labels. Extensions are compared separately. Ambiguous national numbers remain separate; no default country or local area code is guessed. Duplicate suggestions use the same full-number rules across all active contacts rather than matching only the last digits. Embedded raster contact photos have local thumbnails. Identical photo contents with compatible metadata are consolidated; distinct photos and photo URLs are preserved. Omit outdated photos or choose the first photo in the export. External references are never fetched; some address books display only the first photo. High-confidence groups with conflicting fields or members linked only by weaker matches are left for individual review. The highlighted merge button follows the currently checked cards: **Merge selected interactively** is recommended for different values or incompatible metadata, and **Merge selected** for agreeing fields, missing fields and compatible parameter combinations. Ignorable technical and empty fields do not trigger review. Both options remain available, and at least two cards must be checked. After each import the tool opens **Suggested duplicates** if there are suggestions, otherwise **Contacts**. In the duplicate list, use the trash button on a card to move only that card to Trash, or **Trash entire group** to move all cards in that group to Trash (regardless of merge checkboxes). Both actions are reversible via Trash. When the last duplicate suggestion is resolved, trashed or dismissed, the duplicate list returns to Contacts; explicitly opening Trash or Contacts is respected while working there. Export notices are limited to multiple photos and the absence of labels/photos in CSV. Binary values can be kept or omitted, not edited. Cancel leaves all contacts unchanged; closing either editor with unsaved edits requires confirmation. Confirming a merge creates a new contact and moves all originals to Trash. The editor immediately switches to a short progress display while the duplicate list is regenerated; submission and dismissal are blocked until the merge is complete.

Explicitly HTML-marked NOTE and X-ALT-NOTE properties (FMTTYPE or MEDIATYPE) that contain only empty formatting wrappers, whitespace and metadata are omitted by default in merges. FMTTYPE is an iCalendar parameter, not a standard vCard parameter; this is a narrow exporter compatibility rule. Meaningful or unfamiliar markup is kept, and the interactive merge can reselect blank HTML notes. Unmerged original contacts and their export are not changed. Imported HTML is never rendered or fetched.

Genuinely empty values, including whitespace-only entries and entirely empty structured fields, are treated as absent in merge/edit dialogs and cleaned VCF/CSV export. While editing, clearing a value leaves the input available for correction but the empty field is not exported. Meaningful parameters (such as an address's LABEL, GEO or TZ, or exporter-specific data) and grouped formatted-address labels are preserved; parameter-only addresses with different actual data are not treated as duplicates. Required FN and N are generated from each other as before when possible; a completely nameless vCard 3.0 export uses structural name placeholders rather than inventing a name. Original imported cards are not changed by opening the editors.

Known UTF-8/ASCII CHARSET declarations and 7BIT/8BIT text encodings do not affect comparisons, metadata choices, or UTF-8 export. Decoded quoted-printable is already plain text; binary B/BASE64 encodings are normalized to b for export and hidden in the editor. Other legacy or unknown charset/encoding declarations remain visible rather than being assumed equivalent. Semantic parameters (including VALUE, LANGUAGE, FMTTYPE and custom metadata) remain distinct.

Comparison rows ignore missing values: fields that agree wherever present, including fields present in only one card, have no agreement message or conflict highlighting. Different values that would both be retained are highlighted in warm red; for structured fields, only the disagreeing component rows receive this emphasis. Mutually exclusive alternatives (such as FN and N) and manually resolved value conflicts use a muted row label and ordinary backgrounds for retained entries instead. In structured fields, omitted components not matching any retained component have a red outline on the muted omission fill; matching omitted components remain muted without an outline. Only disagreement between retained components receives the stronger red background. Non-mergeable metadata differences are amber, and automatically mergeable TYPE and supplemental parameter differences are pale blue, confined to the parameter controls rather than the identical contact values. Omitted values have a muted reddish-grey background to indicate information not included in the merge, while empty fields remain neutral. If only a parameter variant is omitted and its value is retained elsewhere, the value stays neutral. Highlighting updates while editing. Rows whose values agree wherever present are hidden by default. Use **Show all fields** (with the hidden-row count) to restore them, and **Hide non-conflicting fields** to return to the focused view. Matching consolidated-field summaries are also hidden. The N row is always visible; a row being edited remains visible until focus leaves it. The view preference is reused within the session and does not change any field selections or count as an edit. Contact text and human-readable label parameters are compared after trimming and collapsing horizontal whitespace runs to one space. Structured names and addresses are normalized component by component, keeping escaped punctuation and list boundaries intact. Internal line breaks, formatted markup, opaque identifiers/binary data, URI contents and quoted email local-part spaces remain significant. Among whitespace-only equivalents, keep the shortest existing retained spelling rather than rewriting unique values; ties keep the original preference. No additional spelling notice is shown for whitespace-only differences. Equivalent email and phone values count as the same field despite case or phone punctuation/spacing (including unambiguous national/international matches). Matching fields with the same metadata toggle together; different metadata or standard TYPE labels still remain independent. When equivalent values are consolidated, the export prefers an existing email spelling with fewer uppercase letters, and existing international phone spellings with plausible digit grouping (prefer spaces without guessing country-specific groups). Ties keep the chosen metadata owner's spelling. The chosen spelling is marked in the interactive comparison when source spellings differ, independently of the metadata variant; excluded copies do not supply a spelling.

The filename is session-only metadata and does not appear in VCF or CSV. For a merged card it lists all selected source files, not individual field origins. VCF export still uses vCard 3.0 and omits REV and PRODID; it is not guaranteed to be lossless. Keep the original files.

## Duplicate scoring configuration / Konfiguration av dubblettsökning

Optionally copy `vcf-config.example.js` to `vcf-config.js` next to the HTML file and edit the settings. Reload the page after changing it. The local configuration is ignored by Git and works even when opening the HTML directly via `file://`. When the file is absent, the built-in defaults are used without an in-app warning. The file is a trusted local JavaScript assignment containing JSON-compatible settings, not an uploaded contact file.

| Match | Default points |
|---|---:|
| Same email address | 3 |
| Same phone number | 3 |
| Exact normalized name | 3 |
| Similar name | 2 |
| Same surname and first initial | 1.5 |
| Exact normalized organization | 1.5 |
| Similar organization | 1 |

Name tiers and organization tiers are mutually exclusive within their respective categories. Similarity defaults to 0.87 for both and uses normalized Levenshtein similarity. Phone/email matching is unchanged. The duplicate threshold defaults to 3, medium confidence to 3.5 and high confidence to 5; identical names alone therefore suggest review, not automatic merging. Every member of a bulk auto-merge group must be connected by high-confidence phone/email matches, with no conflicting fields. Scores must be finite nonnegative numbers (0 disables that match's contribution); similarity must be between 0 and 1 and thresholds must be positive and ordered. Invalid or missing settings fall back to their defaults (an inconsistent threshold ordering restores all three default thresholds).

The first import still runs a complete pairwise comparison. After a merge, edit, deletion, restore or later import, the tool retains pair scores between unchanged contacts and compares only new or changed cards against the active contacts. It rebuilds connected duplicate groups from the retained and new matching edges, so removing a bridge can also split a group. The global country-aware phone context is refreshed: if an international anchor changes the meaning or ambiguity of a national number, those affected contacts are compared again. Group summaries reuse previous pair scores where available; newly joined groups may require additional comparisons between members. The cache keeps scores only for pairs within suggested groups, not for unrelated contacts. Edits to fields unrelated to matching (such as NOTE) and dismissing a suggestion require no new pair scoring.

## Funktioner

- Parser för vCard 2.1, 3.0 och 4.0 (vikta rader, quoted-printable, grupperade fält som `item1.TEL`, base64-fält som foton)
- Dubblettsökning och sammanslagning med landskodsspecifik normalisering: `+46 70 123 45 67` = `0701234567` = `0046701234567` om matchningen är entydig. Olika landskoder och anknytningar jämförs separat. E-post utan skiftläge, namn utan diakriter (`Åsa` = `Asa`).
- Snabb sammanslagning eller interaktiv sammanslagning med förhandsvisning, redigering och val av varje fält. Sammanslagning kombinerar TYPE-etiketter för matchande telefonnummer, e-postadresser och adresser, bevarar olika anpassade etiketter och binära värden samt skiljer på grupper från olika kort.
- Källfilens namn visas för varje kontakt. Sammanslagna kontakter visar alla bidragande filnamn. Informationen stannar i webbläsaren och exporteras inte.
- Lokala fotominiatyrer, val av vilka foton som behålls och vilket som exporteras först. Externa fotolänkar bevaras men hämtas aldrig.
- Redigering av namn, telefoner, e-post, organisation, titel och anteckningar
- Papperskorg – vid interaktiv sammanslagning sparas alla original där; vid snabb sammanslagning ersätts det primära kortet av resultatet och övriga original flyttas dit.
- Export till renad VCF (standardenlig: CRLF, radvikning vid 75 tecken, korrekt escaping) eller CSV

## Säkerhetstips

Exporten normaliseras till vCard 3.0 och utelämnar REV och PRODID. Redigering av ett fält bevarar dess parametrar och gruppkopplingar om de inte ändras uttryckligen. CSV innehåller bara ett urval av fälten. Fullständig konvertering mellan alla vCard-versioner och äldre teckenkodningar stöds inte.

Spara alltid en säkerhetskopia av din ursprungliga `.vcf` innan du städar – även om verktyget bara arbetar i papperskorgen.

## Dialing-prefix metadata / Riktnummermetadata

The country calling codes and straightforward national trunk prefixes are extracted from [libphonenumber PhoneNumberMetadata.xml](https://github.com/google/libphonenumber/blob/48eba20d8b96f304d59d0a0f268949cb68b1103f/resources/PhoneNumberMetadata.xml) (revision 48eba20d8b96f304d59d0a0f268949cb68b1103f, Apache-2.0; copyright The Libphonenumber Authors). The compact table and third-party license are embedded in the HTML, so the app still runs offline without dependencies. Complex carrier prefixes, number-plan transformations and missing local area codes are deliberately not inferred; this is not full phone-number validation.

Maintainers can regenerate the table by downloading that metadata (or a newer reviewed revision), running

```bash
python3 scripts/update-dialing-prefixes.py /path/to/PhoneNumberMetadata.xml
```

and replacing the inline `NATIONAL_DIALING_PREFIXES` table and source revision in the HTML. Rerun the test suite after updating.

## Filer

| Fil | Beskrivning |
|-----|-------------|
| `vcf-rensare.html` | Själva verktyget (öppnas i webbläsaren) – innehåller både svenska och engelska |
| `index.html` | Omdirigerar till verktyget |
| `sv/index.html` · `en/index.html` | Språkstubbar: omdirigerar till `?lang=sv` / `?lang=en` |
| `exempel-kontakter.vcf` | Exempelfil att prova med – innehåller blandade vCard-versioner och dubbletter |
| `test-vcf-cleaner.js` | Testsvit för kärnlogiken (parser, dubbletter, sammanslagning, export, i18n) |
| `test-dialog-scroll.js` | Valfritt webbläsartest för rullning i redigeringsdialoger |
| `test-field-agreement.js` | Valfritt webbläsartest för jämförelse, länkade val och exportformat |
| `test-singleton-selection.js` | Valfritt webbläsartest för UID-val och beroende etiketter |
| `test-review-filter.js` | Valfritt webbläsartest för granskningsmarkeringar och visningsfilter |
| `test-technical-fields.js` | Valfritt webbläsartest för UID och sorteringsnycklar |
| `test-structured-components.js` | Valfritt webbläsartest för strukturerade namnfält, adresser och organisationer |
| `test-parameter-review.js` | Valfritt webbläsartest för tekniska parametrar och parametermarkering |
| `test-whitespace-review.js` | Valfritt webbläsartest för blankstegsnormalisering och kortaste befintliga värde |
| `test-merge-progress.js` | Valfritt webbläsartest för sammanslagningsstatus och säker återställning vid fel |
| `test-duplicate-triage.js` | Valfritt webbläsartest för papperskorgsåtgärder och standardflik efter import |
| `test-merge-recommendation.js` | Valfritt webbläsartest för rekommenderad sammanslagningsmetod och markerade kort |
| `test-duplicate-updates.js` | Valfritt webbläsartest för lokal konfiguration och inkrementell dubblettsökning |

## Köra testerna

Kräver [Node.js](https://nodejs.org/):

```bash
node test-vcf-cleaner.js
```

Testsviten extraherar automatiskt JavaScript-kärnan ur `vcf-rensare.html`, så verktyget och testerna kan aldrig gå ur synk.

Optional browser regression tests for scroll isolation, field agreement, UID/label selection and review filtering in the merge and edit dialogs
(requires Playwright and Chromium only for the test, not for the tool):

```bash
npm install --no-save --no-package-lock playwright
npx playwright install chromium
node test-dialog-scroll.js
node test-field-agreement.js
node test-singleton-selection.js
node test-review-filter.js
node test-technical-fields.js
node test-structured-components.js
node test-parameter-review.js
node test-whitespace-review.js
node test-merge-progress.js
node test-duplicate-updates.js
node test-merge-recommendation.js
node test-duplicate-triage.js
```

## Licens

MIT
