/**
 * Data model, version 2.
 *
 * Dates are plain strings so that nothing depends on a time zone:
 *   "2020"         a whole year
 *   "2020-03"      a whole month
 *   "2020-03-15"   one day
 * A range event's end may also be "present" (still going on).
 */
export type DateStr = string;
export const PRESENT = 'present';

export type EventType = 'range' | 'milestone' | 'life';

export interface Place {
  city?: string;
  country?: string;
  lat?: number;
  lng?: number;
}

export interface TimelineEvent {
  id: string;
  title: string;
  /** range: a period. milestone: a point inside a lane. life: a point drawn as a line across every lane. */
  type: EventType;
  start: DateStr;
  /** Only for ranges. Missing means a one-day range. */
  end?: DateStr;
  categoryId?: string;
  /** Overrides the category colour when set. */
  color?: string;
  notes?: string;
  important?: boolean;
  parentId?: string;
  place?: Place;
  /** Marker for a milestone, in place of the default diamond. */
  emoji?: string;
  /** Preferred row inside the lane. The layout uses it when the row is free. */
  row?: number;
  url?: string;
  /** Where an imported event came from, e.g. "linkedin". */
  source?: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  hidden?: boolean;
  collapsed?: boolean;
}

export interface TimelineDoc {
  format: 'timeline';
  version: 2;
  id: string;
  title: string;
  description?: string;
  /** Lets the axis show your age. */
  birthDate?: DateStr;
  categories: Category[];
  events: TimelineEvent[];
  createdAt: string;
  updatedAt: string;
}

export const UNCATEGORIZED = '__none__';
