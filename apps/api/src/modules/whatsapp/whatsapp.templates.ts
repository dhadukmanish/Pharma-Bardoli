/**
 * The message bodies, and the placeholders the agency can put in them.
 *
 * Deliberately plain and deliberately short. The client rewrites these in their own words
 * from Settings - these are the opening offer, not the final text. Gujarati is expected;
 * the placeholders work the same whatever language the sentence around them is in.
 */

export const PLACEHOLDERS = {
  doctor_name: "The doctor's name",
  clinic: 'Their hospital or clinic',
  scheme_name: 'The scheme they have joined',
  target: 'The scheme target, e.g. ₹1,00,000',
  achieved: 'What they have purchased so far',
  remaining: 'What is still to go',
  percent: 'How far along they are, e.g. 75',
  /**
   * The scheme's own description, which the agency writes as a full sentence ("Achieve
   * Rs 1,00,000 net purchase and get a 3 nights Goa trip..."). Put it on a line of its
   * own - inside another sentence it reads as nonsense.
   */
  reward: "The scheme's description, as its own sentence",
  salesperson_name: 'The MR who calls on them',
  doctor_count: 'How many doctors the MR is tracking',
  company_name: 'The agency name from Settings',
  company_phone: "The agency's phone number",
} as const;

export type PlaceholderKey = keyof typeof PLACEHOLDERS;

export const DEFAULT_PROGRESS_TEMPLATE = [
  'Namaste {doctor_name},',
  '',
  'Your progress on {scheme_name}:',
  '{achieved} of {target} ({percent}%)',
  '{remaining} still to go.',
  '',
  '- {company_name}',
].join('\n');

/**
 * `{reward}` sits on a line of its own, not inside a sentence. It is filled with the
 * scheme's `details`, which the agency writes as a whole sentence - "Your Achieve Rs
 * 1,00,000 net purchase and get a Goa trip. is confirmed" is what happens otherwise.
 */
export const DEFAULT_ACHIEVED_TEMPLATE = [
  'Congratulations {doctor_name}!',
  '',
  'You have completed {scheme_name} - {achieved} against a target of {target}.',
  '',
  '{reward}',
  '',
  'We will be in touch to arrange it.',
  '',
  '- {company_name}',
].join('\n');

export const DEFAULT_SUMMARY_TEMPLATE = [
  '{salesperson_name}, your scheme summary:',
  '',
  '{achieved} of {target} across {doctor_count} doctors ({percent}%)',
  '',
  '- {company_name}',
].join('\n');

/**
 * Fills `{placeholder}` from the values given. An unknown placeholder is left exactly as
 * it was typed rather than blanked: the agency sees their own typo in the test message and
 * can fix it, where an empty gap would just look like missing data.
 */
export const fillTemplate = (
  template: string,
  values: Partial<Record<PlaceholderKey, string | number>>,
): string =>
  template.replace(/\{([a-z_]+)\}/g, (whole, key: string) => {
    const value = values[key as PlaceholderKey];
    return value === undefined || value === null ? whole : String(value);
  });
