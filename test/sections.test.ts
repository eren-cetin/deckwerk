import { describe, expect, it } from 'vitest';
import {
  addSection,
  addSubsection,
  adoptSection,
  pinSections,
  pruneSections,
  removeSection,
  renameSection,
  reparentSubsection,
  sectionRuns,
  slidePlaces,
  slideSections,
} from '../src/shared/sections.js';

/**
 * Sections are names on runs of slides; these are the rules the rail, undo
 * and the agent outline all read them by.
 */

type Deck = { sections: Array<{ id: string; name: string; parent?: string }>; slides: Array<{ id: string; section?: string }> };

const deck = (count: number): Deck => ({
  sections: [],
  slides: Array.from({ length: count }, (_, index) => ({ id: `s${index + 1}` })),
});

const runs = (target: Deck) => sectionRuns(target)
  .map((run) => [run.section?.name ?? null, run.start, run.end]);

describe('which section a slide is in', () => {
  it('inherits from the slide before it, and ignores sections the deck lacks', () => {
    const target = deck(4);
    target.sections = [{ id: 'a', name: 'Intro' }];
    target.slides[1].section = 'a';
    target.slides[3].section = 'gone';
    expect(slideSections(target)).toEqual([null, 'a', 'a', 'a']);
    expect(runs(target)).toEqual([[null, 0, 0], ['Intro', 1, 3]]);
  });
});

describe('adding, naming and removing sections', () => {
  it('gives the slides before the first section a default section of their own', () => {
    const target = deck(5);
    addSection(target, 2, 'Method');
    expect(runs(target)).toEqual([['Default section', 0, 1], ['Method', 2, 4]]);
    expect(target.sections.map((section) => section.name)).toEqual(['Default section', 'Method']);
  });

  it('splits the section a new one starts in, and lists sections in slide order', () => {
    const target = deck(6);
    addSection(target, 0, 'Intro');
    addSection(target, 4, 'Results');
    addSection(target, 2, 'Method');
    expect(runs(target)).toEqual([['Intro', 0, 1], ['Method', 2, 3], ['Results', 4, 5]]);
    expect(target.sections.map((section) => section.name)).toEqual(['Intro', 'Method', 'Results']);
  });

  it('renames, keeping the old name for an empty one', () => {
    const target = deck(2);
    const id = addSection(target, 0, 'Intro');
    renameSection(target, id, '  Opening ');
    expect(target.sections[0].name).toBe('Opening');
    renameSection(target, id, '   ');
    expect(target.sections[0].name).toBe('Opening');
  });

  it('removes a section but keeps its slides in the one before, or after for the first', () => {
    const target = deck(6);
    const intro = addSection(target, 0, 'Intro');
    const method = addSection(target, 2, 'Method');
    addSection(target, 4, 'Results');
    removeSection(target, method);
    expect(runs(target)).toEqual([['Intro', 0, 3], ['Results', 4, 5]]);
    removeSection(target, intro);
    expect(runs(target)).toEqual([['Results', 0, 5]]);
  });
});

describe('membership through edits', () => {
  it('keeps a section when its first slide is deleted', () => {
    const target = deck(5);
    addSection(target, 0, 'Intro');
    addSection(target, 2, 'Method');
    pinSections(target);
    target.slides.splice(2, 1);
    pruneSections(target);
    expect(runs(target)).toEqual([['Intro', 0, 1], ['Method', 2, 3]]);
  });

  it('forgets a section whose slides are all gone', () => {
    const target = deck(3);
    addSection(target, 0, 'Intro');
    addSection(target, 2, 'Outro');
    target.slides.pop();
    pruneSections(target);
    expect(target.sections.map((section) => section.name)).toEqual(['Intro']);
  });

  it('moves a slide into the section it is dropped in, leaving its old one whole', () => {
    const target = deck(4);
    const intro = addSection(target, 0, 'Intro');
    addSection(target, 2, 'Method');
    pinSections(target);
    // s1 moves to the end, into Method.
    target.slides.push(target.slides.shift()!);
    adoptSection(target, new Set(['s1']), slideSections(target)[2]);
    expect(runs(target)).toEqual([['Intro', 0, 0], ['Method', 1, 3]]);
    expect(target.slides[0].section).toBe(intro);
  });
});

describe('subsections', () => {
  /** A section's parts as [name, start, end]; null is its own slides. */
  const parts = (target: Deck) => sectionRuns(target)
    .map((run) => [run.section?.name ?? null, (run.parts ?? []).map((part) => [part.section?.name ?? null, part.start, part.end])]);

  /** Intro 0-1; Method 2-7 with Setup 4-5 and Data 6-7. */
  const outlined = () => {
    const target = deck(8);
    const intro = addSection(target, 0, 'Intro');
    const method = addSection(target, 2, 'Method');
    const setup = addSubsection(target, 4, 'Setup');
    const data = addSubsection(target, 6, 'Data');
    return { target, intro, method, setup, data };
  };

  it('starts one inside the section, running to the next subsection or the section’s end', () => {
    const { target, method, setup } = outlined();
    expect(runs(target)).toEqual([['Intro', 0, 1], ['Method', 2, 7]]);
    expect(parts(target)[1]).toEqual(['Method', [[null, 2, 3], ['Setup', 4, 5], ['Data', 6, 7]]]);
    expect(slidePlaces(target)[5]).toEqual({ section: method, subsection: setup });
    expect(slideSections(target)[5]).toBe(method);
    expect(target.sections.map((section) => section.name)).toEqual(['Intro', 'Method', 'Setup', 'Data']);
    expect(target.sections[2].parent).toBe(method);
  });

  it('gives slides in no section a default section to hold the subsection', () => {
    const target = deck(3);
    addSubsection(target, 1, 'Aside');
    expect(parts(target)).toEqual([['Default section', [[null, 0, 0], ['Aside', 1, 2]]]]);
  });

  it('keeps a slide that names the section after a subsection began in that subsection', () => {
    const { target, method, setup } = outlined();
    target.slides[5].section = method;
    expect(slidePlaces(target)[5].subsection).toBe(setup);
  });

  it('reads an entry whose parent is missing or is itself a subsection as a section', () => {
    const target = deck(3);
    target.sections = [
      { id: 'a', name: 'A' }, { id: 'b', name: 'B', parent: 'a' },
      { id: 'c', name: 'C', parent: 'b' }, { id: 'd', name: 'D', parent: 'gone' },
    ];
    target.slides[0].section = 'b';
    target.slides[1].section = 'c';
    target.slides[2].section = 'd';
    expect(runs(target)).toEqual([['A', 0, 0], ['C', 1, 1], ['D', 2, 2]]);
  });

  it('hands the subsections that lie wholly after a new section to that section', () => {
    const { target, setup, data } = outlined();
    const split = addSection(target, 5, 'Results');
    expect(parts(target)).toEqual([
      ['Intro', [[null, 0, 1]]],
      ['Method', [[null, 2, 3], ['Setup', 4, 4]]],
      ['Results', [[null, 5, 5], ['Data', 6, 7]]],
    ]);
    expect(target.sections.find((section) => section.id === data)!.parent).toBe(split);
    expect(target.sections.find((section) => section.id === setup)!.parent).not.toBe(split);
  });

  it('removes a subsection into the one before it, or into the section when it was the first', () => {
    const { target, setup, data } = outlined();
    removeSection(target, data);
    expect(parts(target)[1]).toEqual(['Method', [[null, 2, 3], ['Setup', 4, 7]]]);
    removeSection(target, setup);
    expect(parts(target)[1]).toEqual(['Method', [[null, 2, 7]]]);
    expect(target.sections.map((section) => section.name)).toEqual(['Intro', 'Method']);
  });

  it('removes a section and passes its subsections to the section that takes its slides', () => {
    const { target, intro, method } = outlined();
    removeSection(target, method);
    expect(parts(target)).toEqual([['Intro', [[null, 0, 3], ['Setup', 4, 5], ['Data', 6, 7]]]]);
    removeSection(target, intro);
    expect(runs(target)).toEqual([[null, 0, 3], ['Setup', 4, 5], ['Data', 6, 7]]);
    expect(target.sections.every((section) => !section.parent)).toBe(true);
  });

  it('keeps subsections through deletes, and forgets one whose slides are all gone', () => {
    const { target } = outlined();
    pinSections(target);
    target.slides.splice(4, 2);
    pruneSections(target);
    expect(parts(target)[1]).toEqual(['Method', [[null, 2, 3], ['Data', 4, 5]]]);
    expect(target.sections.map((section) => section.name)).toEqual(['Intro', 'Method', 'Data']);
  });

  it('keeps a section whose slides are all in its subsections', () => {
    const target = deck(2);
    addSection(target, 0, 'Intro');
    addSubsection(target, 0, 'Why');
    pruneSections(target);
    expect(parts(target)).toEqual([['Intro', [['Why', 0, 1]]]]);
  });

  it('moves a subsection under another section', () => {
    const { target, intro, data } = outlined();
    pinSections(target);
    target.slides.splice(2, 0, ...target.slides.splice(6, 2));
    reparentSubsection(target, data, intro);
    expect(parts(target)).toEqual([
      ['Intro', [[null, 0, 1], ['Data', 2, 3]]],
      ['Method', [[null, 4, 5], ['Setup', 6, 7]]],
    ]);
    expect(target.sections.map((section) => section.name)).toEqual(['Intro', 'Data', 'Method', 'Setup']);
  });
});
