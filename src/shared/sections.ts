import type { Deck, Slide } from './deck.js';
import { makeId } from './geometry.js';

/**
 * Sections: named runs of slides, folded together in the slide rail. A
 * section may be divided once more, into subsections: entries of the same
 * list that name the section they are part of.
 *
 * The deck lists the sections by id and name; each slide names the section it
 * belongs to. A slide that names none -- one just added, duplicated, pasted or
 * written by an agent -- belongs to the section of the slide before it, so it
 * lands in the section it was put into without anyone filing it there. Slides
 * before the first section belong to none and show without a header.
 *
 * Membership travels with a slide: dragged elsewhere it joins the section it
 * is dropped into, and the section it left keeps the rest of its slides.
 */

export interface DeckSection {
  id: string;
  name: string;
  /** The section this one is a subsection of; absent on a section. */
  parent?: string;
}

/** One header's worth of slides: a section, a subsection, or slides under neither. */
export interface SectionRun {
  section: DeckSection | null;
  /** First and last slide index, inclusive. */
  start: number;
  end: number;
  /**
   * On a section's run, its slides split by subsection, in order. The part
   * whose `section` is null is the section's own slides, before its first
   * subsection.
   */
  parts?: SectionRun[];
}

/** Where a slide sits: its section, and its subsection inside that. */
export interface SlidePlace {
  section: string | null;
  subsection: string | null;
}

type Sectioned = Pick<Deck, 'sections'> & { slides: Array<Pick<Slide, 'id' | 'section'>> };

/**
 * The section each subsection belongs to, by id. A parent that is missing,
 * or is itself a subsection, is no parent: that entry reads as a section, so
 * a hand-written deck can never nest deeper than the rail can show.
 */
function parents(deck: Sectioned): Map<string, string> {
  const byId = new Map(deck.sections.map((section) => [section.id, section]));
  const out = new Map<string, string>();
  for (const section of deck.sections) {
    const parent = section.parent && section.parent !== section.id ? byId.get(section.parent) : undefined;
    if (parent && !parent.parent) out.set(section.id, parent.id);
  }

  return out;
}

/**
 * Where each slide is, by index: what it names, or what it inherits.
 *
 * A subsection ends only where another subsection or section starts, so a
 * slide naming the section itself after one of its subsections has begun is
 * still in that subsection. That keeps the model to what the rail can draw:
 * a section's own slides come first, its subsections after.
 */
export function slidePlaces(deck: Sectioned): SlidePlace[] {
  const known = new Set(deck.sections.map((section) => section.id));
  const parentOf = parents(deck);
  const out: SlidePlace[] = [];
  let current: SlidePlace = { section: null, subsection: null };
  for (const slide of deck.slides) {
    if (slide.section && known.has(slide.section)) {
      const parent = parentOf.get(slide.section);
      if (parent) current = { section: parent, subsection: slide.section };
      else if (slide.section !== current.section) current = { section: slide.section, subsection: null };
    }

    out.push(current);
  }

  return out;
}

/** The section each slide is in, by index: its own, or the one it inherits. */
export function slideSections(deck: Sectioned): Array<string | null> {
  return slidePlaces(deck).map((place) => place.section);
}

/** The slides grouped under their headers, in deck order. */
export function sectionRuns(deck: Sectioned): SectionRun[] {
  const byId = new Map(deck.sections.map((section) => [section.id, section]));
  const runs: SectionRun[] = [];
  slidePlaces(deck).forEach((place, index) => {
    let run = runs[runs.length - 1];
    if (run && (run.section?.id ?? null) === place.section) {
      run.end = index;
    } else {
      run = { section: place.section ? byId.get(place.section)! : null, start: index, end: index, parts: [] };
      runs.push(run);
    }

    const part = run.parts![run.parts!.length - 1];
    if (part && (part.section?.id ?? null) === place.subsection) part.end = index;
    else run.parts!.push({ section: place.subsection ? byId.get(place.subsection)! : null, start: index, end: index });
  });
  return runs;
}

/**
 * Write every slide's effective place onto it, so a later change to the
 * slides around one (a delete, a move) cannot quietly move it into another.
 */
export function pinSections(deck: Sectioned): void {
  slidePlaces(deck).forEach((place, index) => {
    const id = place.subsection ?? place.section;
    if (id) deck.slides[index].section = id;
    else delete deck.slides[index].section;
  });
}

/** Forget sections and subsections no slide is in any more. */
export function pruneSections(deck: Sectioned): void {
  const used = new Set<string | null>();
  for (const place of slidePlaces(deck)) used.add(place.section).add(place.subsection);

  deck.sections = deck.sections.filter((section) => used.has(section.id));
}

/** List the sections as the rail shows them: in slide order, each before its subsections. */
function orderSections(deck: Sectioned): void {
  const byId = new Map(deck.sections.map((section) => [section.id, section]));
  const ordered = new Set<DeckSection>();
  for (const place of slidePlaces(deck)) {
    if (place.section) ordered.add(byId.get(place.section)!);
    if (place.subsection) ordered.add(byId.get(place.subsection)!);
  }

  for (const section of deck.sections) ordered.add(section);

  deck.sections = [...ordered];
}

/** Give slides that are in no section a "Default section", so each has a header to fold under. */
function sectionLeadIn(deck: Sectioned, places: SlidePlace[], until: number): void {
  const lead = makeId('section');
  let any = false;
  for (let index = 0; index < until; index++) {
    if (places[index].section) continue;
    deck.slides[index].section = lead;
    any = true;
  }

  if (any) deck.sections.unshift({ id: lead, name: 'Default section' });
}

/**
 * Start a new section at slide `at`, running to the end of the section it
 * was in. With no sections yet and slides before `at`, those get a "Default
 * section" of their own, so every slide has a header to fold under.
 * Subsections that lie wholly in the new section's slides become its own.
 * Returns the new section's id.
 */
export function addSection(deck: Sectioned, at: number, name: string): string {
  pinSections(deck);
  const places = slidePlaces(deck);
  const id = makeId('section');
  if (deck.sections.length === 0 && at > 0) sectionLeadIn(deck, places, at);

  const from = places[at]?.section ?? null;
  let end = at;
  while (end + 1 < deck.slides.length && places[end + 1].section === from) end += 1;

  const inside = (index: number): boolean => index >= at && index <= end;
  const whole = new Set(places.map((place) => place.subsection));
  places.forEach((place, index) => {
    if (!inside(index)) whole.delete(place.subsection);
  });
  deck.sections.push({ id, name });
  for (let index = at; index <= end; index++) {
    const subsection = places[index].subsection;
    if (subsection && whole.has(subsection)) continue;
    deck.slides[index].section = id;
  }

  for (const section of deck.sections) {
    if (whole.has(section.id)) section.parent = id;
  }

  orderSections(deck);
  return id;
}

/**
 * Start a new subsection at slide `at`, running to the next subsection or
 * the end of the section. A slide in no section first gets a "Default
 * section" with the others like it, since a subsection needs a section.
 * Returns the new subsection's id.
 */
export function addSubsection(deck: Sectioned, at: number, name: string): string {
  pinSections(deck);
  let places = slidePlaces(deck);
  if (!places[at]?.section) {
    sectionLeadIn(deck, places, deck.slides.length);
    places = slidePlaces(deck);
  }

  const from = places[at];
  const id = makeId('section');
  deck.sections.push({ id, name, parent: from.section! });
  for (let index = at; index < deck.slides.length; index++) {
    if (places[index].section !== from.section || places[index].subsection !== from.subsection) break;
    deck.slides[index].section = id;
  }

  orderSections(deck);
  return id;
}

export function renameSection(deck: Sectioned, id: string, name: string): void {
  const section = deck.sections.find((candidate) => candidate.id === id);
  if (section) section.name = name.trim() || section.name;
}

/**
 * Remove a section or subsection but keep its slides.
 *
 * A section's slides join the section before it, or, for the first section,
 * the one after it, and its subsections go with them. A subsection's slides
 * join the subsection before it, or the section itself when it was the first.
 */
export function removeSection(deck: Sectioned, id: string): void {
  pinSections(deck);
  const places = slidePlaces(deck);
  const drop = (): void => {
    deck.sections = deck.sections.filter((section) => section.id !== id);
  };
  const subFirst = places.findIndex((place) => place.subsection === id);
  if (subFirst !== -1) {
    const parent = places[subFirst].section!;
    const before = subFirst > 0 && places[subFirst - 1].section === parent ? places[subFirst - 1] : null;
    const heir = before?.subsection ?? parent;
    deck.slides.forEach((slide, index) => {
      if (places[index].subsection === id) slide.section = heir;
    });
    drop();
    return;
  }

  const first = places.findIndex((place) => place.section === id);
  if (first === -1) {
    drop();
    return;
  }

  const before = first > 0 ? places[first - 1] : null;
  const after = places.find((place, index) => index > first && place.section !== id)?.section ?? null;
  const heir = before?.section ?? after;
  // Joining the section before means joining where it left off, which is its
  // last subsection when it has any.
  const own = before?.section ? before.subsection ?? before.section : after;
  deck.slides.forEach((slide, index) => {
    if (places[index].section !== id || places[index].subsection) return;
    if (own) slide.section = own;
    else delete slide.section;
  });
  for (const section of deck.sections) {
    if (section.parent !== id) continue;
    // With no section left to take them, the subsections are the sections.
    if (heir) section.parent = heir;
    else delete section.parent;
  }

  drop();
}

/**
 * Put moved slides into the section they now sit in. `section` is the
 * section or subsection the drop chose; null keeps the slide before them
 * deciding.
 */
export function adoptSection(deck: Sectioned, slideIds: ReadonlySet<string>, section: string | null): void {
  for (const slide of deck.slides) {
    if (!slideIds.has(slide.id)) continue;
    if (section) slide.section = section;
    else delete slide.section;
  }
}

/**
 * Make a subsection one of `parent`'s, after its slides were moved there.
 */
export function reparentSubsection(deck: Sectioned, id: string, parent: string): void {
  const section = deck.sections.find((candidate) => candidate.id === id);
  if (section && deck.sections.some((candidate) => candidate.id === parent && !candidate.parent)) {
    section.parent = parent;
  }

  orderSections(deck);
}
