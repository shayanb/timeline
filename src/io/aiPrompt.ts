/** A prompt to paste into any AI chat with a life story; the answer pastes straight back into Import. */
export function aiPrompt(categories: string[]): string {
  const cats = categories.length ? categories.join(', ') : 'Home, Education, Career, Projects, Travel';
  return `Turn the story below into a timeline, as CSV.

Use exactly this header row:
id,title,start,end,type,category,isImportant,parentId,location_city,location_country,metadata

Rules:
- One row per event. Reply with the CSV only, inside one code block, with no commentary.
- start and end are dates: YYYY-MM-DD, or YYYY-MM when only the month is known, or YYYY when only the year is known. Never invent a day or month the story doesn't give.
- type is one of:
  - range: a period with a duration (a job, a degree, living somewhere, a trip, a project). Needs start and end. If it is still going on, write "present" as the end.
  - milestone: a single moment inside a period (a promotion, a launch, a graduation). Leave end empty.
  - life: a turning point of the whole life (a birth, a wedding, a move to another country). Leave end empty.
- category: reuse one of these where it fits: ${cats}. Add a new one only when none fits.
- id: a short unique slug such as job-acme or trip-japan-2019.
- parentId: for a milestone or a shorter period that happened inside a longer one (a promotion inside a job), the id of that longer period. Otherwise empty.
- isImportant: true for the handful of events that matter most, otherwise false.
- location_city and location_country: where it happened, when the story says so. Use the country's common English name.
- metadata: one short sentence of context, or empty.
- Put values that contain a comma in double quotes.
- For a big change, write both the moment and the period: "Moved to Lisbon" as a life event and "Living in Lisbon" as a range.
- If a date is unclear, give the best reading at the right precision instead of guessing more detail.

Story:
[paste your story here]`;
}
