import type { TimelineDoc } from '../model/types';

/** A made-up life, used for the first run and for demos. */
export function sampleDoc(): TimelineDoc {
  const now = new Date().toISOString();
  return {
    format: 'timeline',
    version: 2,
    id: 't_sample',
    title: 'Maya Lind: a sample life',
    birthDate: '1990-04-12',
    createdAt: now,
    updatedAt: now,
    categories: [
      { id: 'home', name: 'Home', color: '#e0962a' },
      { id: 'education', name: 'Education', color: '#8b6cf0' },
      { id: 'career', name: 'Career', color: '#4c7ef3' },
      { id: 'projects', name: 'Projects', color: '#1fa596' },
      { id: 'travel', name: 'Travel', color: '#e05a7b' },
    ],
    events: [
      // Life events
      { id: 'born', title: 'Born in Gothenburg', type: 'life', start: '1990-04-12', place: { city: 'Gothenburg', country: 'Sweden' }, color: '#6b7a90' },
      { id: 'met', title: 'Met Jonas', type: 'life', start: '2015-08-22', color: '#e05a7b', place: { city: 'Berlin', country: 'Germany' } },
      { id: 'wedding', title: 'Wedding', type: 'life', start: '2019-06-15', important: true, color: '#e05a7b', place: { city: 'Lisbon', country: 'Portugal' }, notes: 'Small ceremony by the river, forty guests.' },
      { id: 'ella', title: 'Ella is born', type: 'life', start: '2022-03-03', important: true, color: '#e0962a', place: { city: 'Lisbon', country: 'Portugal' } },

      // Home
      { id: 'home-got', title: 'Gothenburg', type: 'range', start: '1990-04-12', end: '2009-08', categoryId: 'home', place: { city: 'Gothenburg', country: 'Sweden' } },
      { id: 'home-sto', title: 'Stockholm', type: 'range', start: '2009-08', end: '2014-09', categoryId: 'home', place: { city: 'Stockholm', country: 'Sweden' } },
      { id: 'home-ber', title: 'Berlin', type: 'range', start: '2014-09', end: '2018-02', categoryId: 'home', place: { city: 'Berlin', country: 'Germany' } },
      { id: 'home-lis', title: 'Lisbon', type: 'range', start: '2018-02', end: 'present', categoryId: 'home', place: { city: 'Lisbon', country: 'Portugal' } },
      { id: 'flat', title: 'Bought the flat in Alvalade', type: 'milestone', start: '2021-05-20', categoryId: 'home', parentId: 'home-lis', emoji: '🏠', place: { city: 'Lisbon', country: 'Portugal' } },

      // Education
      { id: 'school', title: 'School', type: 'range', start: '1997-08', end: '2009-06', categoryId: 'education', place: { city: 'Gothenburg', country: 'Sweden' } },
      { id: 'bsc', title: 'BSc Computer Science, KTH', type: 'range', start: '2009-08', end: '2012-06', categoryId: 'education', place: { city: 'Stockholm', country: 'Sweden' } },
      { id: 'erasmus', title: 'Exchange in Delft', type: 'range', start: '2011-02', end: '2011-07', categoryId: 'education', parentId: 'bsc', place: { city: 'Delft', country: 'Netherlands' } },
      { id: 'msc', title: 'MSc Interaction Design', type: 'range', start: '2012-08', end: '2014-06', categoryId: 'education', place: { city: 'Stockholm', country: 'Sweden' } },
      { id: 'thesis', title: 'Thesis defended', type: 'milestone', start: '2014-06-04', categoryId: 'education', parentId: 'msc', important: true, place: { city: 'Stockholm', country: 'Sweden' } },
      { id: 'pt-course', title: 'Portuguese, evening classes', type: 'range', start: '2018-09', end: '2020-06', categoryId: 'education', place: { city: 'Lisbon', country: 'Portugal' } },

      // Career
      { id: 'intern', title: 'Intern at Klarna', type: 'range', start: '2013-06', end: '2013-08', categoryId: 'career', place: { city: 'Stockholm', country: 'Sweden' } },
      { id: 'sound', title: 'Product designer at SoundCloud', type: 'range', start: '2014-09', end: '2018-01', categoryId: 'career', place: { city: 'Berlin', country: 'Germany' } },
      { id: 'sound-senior', title: 'Promoted to senior', type: 'milestone', start: '2016-04-01', categoryId: 'career', parentId: 'sound', place: { city: 'Berlin', country: 'Germany' } },
      { id: 'sound-relaunch', title: 'Mobile relaunch', type: 'range', start: '2016-09', end: '2017-05', categoryId: 'career', parentId: 'sound', place: { city: 'Berlin', country: 'Germany' } },
      { id: 'freelance', title: 'Freelance', type: 'range', start: '2018-02', end: '2019-03', categoryId: 'career', place: { city: 'Lisbon', country: 'Portugal' } },
      { id: 'studio', title: 'Design lead at Farol Studio', type: 'range', start: '2019-04', end: 'present', categoryId: 'career', important: true, place: { city: 'Lisbon', country: 'Portugal' } },
      { id: 'studio-partner', title: 'Made partner', type: 'milestone', start: '2023-01-10', categoryId: 'career', parentId: 'studio', important: true, place: { city: 'Lisbon', country: 'Portugal' } },
      { id: 'leave', title: 'Parental leave', type: 'range', start: '2022-03', end: '2022-10', categoryId: 'career', parentId: 'studio', color: '#e0962a', place: { city: 'Lisbon', country: 'Portugal' } },

      // Projects
      { id: 'zine', title: 'Tram 28 photo zine', type: 'range', start: '2018-06', end: '2018-11', categoryId: 'projects', place: { city: 'Lisbon', country: 'Portugal' } },
      { id: 'app', title: 'Tide, a surf forecast app', type: 'range', start: '2020-04', end: '2021-09', categoryId: 'projects', place: { city: 'Lisbon', country: 'Portugal' } },
      { id: 'app-launch', title: 'App Store launch', type: 'milestone', start: '2020-11-02', categoryId: 'projects', parentId: 'app', emoji: '🚀' },
      { id: 'talk', title: 'Talk at Config', type: 'milestone', start: '2024-06-26', categoryId: 'projects', place: { city: 'San Francisco', country: 'United States' } },
      { id: 'book', title: 'Writing a book on maps', type: 'range', start: '2024-09', end: 'present', categoryId: 'projects', place: { city: 'Lisbon', country: 'Portugal' } },

      // Travel
      { id: 'interrail', title: 'Interrail', type: 'range', start: '2010-07-01', end: '2010-08-05', categoryId: 'travel', place: { country: 'Italy' } },
      { id: 'japan', title: 'Japan', type: 'range', start: '2016-10-08', end: '2016-10-29', categoryId: 'travel', place: { city: 'Tokyo', country: 'Japan' } },
      { id: 'patagonia', title: 'Patagonia', type: 'range', start: '2019-11-20', end: '2019-12-18', categoryId: 'travel', place: { country: 'Argentina' } },
      { id: 'azores', title: 'Azores', type: 'range', start: '2021-07-10', end: '2021-07-24', categoryId: 'travel', place: { city: 'Ponta Delgada', country: 'Portugal' } },
      { id: 'canada', title: 'Road trip, British Columbia', type: 'range', start: '2023-08-05', end: '2023-08-27', categoryId: 'travel', place: { city: 'Vancouver', country: 'Canada' } },
      { id: 'morocco', title: 'Morocco', type: 'range', start: '2025-04-12', end: '2025-04-23', categoryId: 'travel', place: { city: 'Marrakesh', country: 'Morocco' } },
    ],
  };
}
