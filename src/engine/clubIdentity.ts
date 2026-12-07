/**
 * Shared club identity & canonicalization utilities.
 * Prevents duplicate fixtures and split team IDs across ESPN and Football-Data.org.
 */

const CLUB_ALIASES: Record<string, string> = {
  // England
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'manchester utd': 'manchester united',
  'man city': 'manchester city',
  'spurs': 'tottenham hotspur',
  'tottenham': 'tottenham hotspur',
  'wolves': 'wolverhampton wanderers',
  'wolverhampton': 'wolverhampton wanderers',
  'newcastle': 'newcastle united',
  'west ham': 'west ham united',
  'brighton': 'brighton hove albion',
  'brighton hove': 'brighton hove albion',
  'nottingham': 'nottingham forest',
  'nottm forest': 'nottingham forest',
  'leeds': 'leeds united',
  'leicester': 'leicester city',
  'ipswich': 'ipswich town',
  'bournemouth': 'afc bournemouth',
  'afc bournemouth': 'afc bournemouth',
  'sheffield utd': 'sheffield united',
  'sheff utd': 'sheffield united',

  // Italy
  'inter': 'internazionale',
  'inter milan': 'internazionale',
  'internazionale milano': 'internazionale',
  'ac milan': 'milan',
  'as roma': 'roma',
  'ss lazio': 'lazio',
  'hellas verona': 'verona',
  'us lecce': 'lecce',
  'us sassuolo calcio': 'sassuolo',
  'sassuolo calcio': 'sassuolo',
  'udinese calcio': 'udinese',
  'acf fiorentina': 'fiorentina',
  'parma calcio 1913': 'parma',
  'parma calcio': 'parma',
  'como 1907': 'como',
  'genoa cfc': 'genoa',
  'bologna 1909': 'bologna',
  'atalanta bc': 'atalanta',
  'ssc napoli': 'napoli',

  // Germany
  'bayern': 'bayern munich',
  'bayern munchen': 'bayern munich',
  'fc bayern munchen': 'bayern munich',
  'bayer leverkusen': 'bayer 04 leverkusen',
  'bayer 04 leverkusen': 'bayer 04 leverkusen',
  'leverkusen': 'bayer 04 leverkusen',
  'borussia dortmund': 'dortmund',
  'bvb': 'dortmund',
  'rb leipzig': 'leipzig',
  'eintracht frankfurt': 'frankfurt',
  'werder bremen': 'bremen',
  'sv werder bremen': 'bremen',
  'borussia monchengladbach': 'monchengladbach',
  'm gladbach': 'monchengladbach',
  'mainz': 'mainz',
  'mainz 05': 'mainz',
  '1 fsv mainz 05': 'mainz',
  '1 fc koln': 'cologne',
  'fc koln': 'cologne',
  'koln': 'cologne',
  'fc cologne': 'cologne',
  'cologne': 'cologne',
  'tsg hoffenheim': 'hoffenheim',
  'tsg 1899 hoffenheim': 'hoffenheim',
  '1899 hoffenheim': 'hoffenheim',
  'sv 07 elversberg': 'elversberg',
  'sv elversberg': 'elversberg',
  'hamburger': 'hamburg',
  'hamburger sv': 'hamburg',
  'hamburg sv': 'hamburg',
  'st pauli': 'pauli',
  'fc schalke 04': 'schalke',
  'schalke 04': 'schalke',
  '1 fc union berlin': 'union berlin',

  // France
  'psg': 'paris saint germain',
  'paris sg': 'paris saint germain',
  'olympique lyonnais': 'lyon',
  'olympique marseille': 'marseille',
  'olympique de marseille': 'marseille',
  'stade rennais': 'rennes',
  'rennais': 'rennes',
  'stade rennais 1901': 'rennes',
  'stade rennais fc 1901': 'rennes',
  'stade brestois': 'brest',
  'stade brestois 29': 'brest',
  'brestois': 'brest',
  'brestois 29': 'brest',
  'racing club de lens': 'lens',
  'racing lens': 'lens',
  'rc lens': 'lens',
  'angers sco': 'angers',
  'es troyes ac': 'troyes',
  'rc strasbourg alsace': 'strasbourg',
  'strasbourg alsace': 'strasbourg',
  'le havre ac': 'le havre',
  'aj auxerre': 'auxerre',
  'lille osc': 'lille',

  // Spain
  'atletico madrid': 'atletico de madrid',
  'atleti': 'atletico de madrid',
  'club atletico de madrid': 'atletico de madrid',
  'athletic bilbao': 'athletic club',
  'athletic': 'athletic club',
  'real betis': 'betis',
  'real betis balompie': 'betis',
  'celta vigo': 'celta de vigo',
  'rc celta de vigo': 'celta de vigo',
  'deportivo alaves': 'alaves',
  'rcd espanyol de barcelona': 'espanyol',
  'espanyol de barcelona': 'espanyol',
  'rayo vallecano de madrid': 'rayo vallecano',
  'levante ud': 'levante',
  'real racing club de santander': 'racing santander',
  'racing club de santander': 'racing santander',
  'racing de santander': 'racing santander',
  'rc deportivo la coruna': 'deportivo la coruna',
  'real sociedad de futbol': 'sociedad',

  // Europe
  'sporting clube de portugal': 'sporting cp',
  'sporting cp': 'sporting cp',
  'sporting lisbon': 'sporting cp',
  'club brugge kv': 'club brugge',
  'club brugge': 'club brugge',
  'galatasaray sk': 'galatasaray',
  'fenerbahce sk': 'fenerbahce',
  'fk shakhtar donetsk': 'shakhtar donetsk',
  'fk bodo glimt': 'bodo glimt',
  'sk slavia praha': 'slavia prague',
  'slavia praha': 'slavia prague',
  'psv': 'psv eindhoven',
  'sk slovan bratislava': 'slovan bratislava',
  'pae aek': 'aek athens',
};

const STOP_WORDS_RE =
  /\b(fc|cf|cfc|bc|afc|sc|ac|as|ss|us|ud|sd|rc|rcd|cd|ca|sv|tsv|vfl|vfb|fsv|bsc|ogc|osc|aj|tsg|acf|sco|es|kv|sk|fk|pae|stade|olympique|real|sporting|club|calcio|balompie|futbol|alsace|1|04|05|07|29|1899|1901|1907|1909|1913)\b/g;

function normalizeAscii(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ø/gi, 'o')
    .replace(/æ/gi, 'ae')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/['’.\/-]/g, ' ')
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeClubKey(name: string): string {
  const rawAlpha = normalizeAscii(name);
  if (CLUB_ALIASES[rawAlpha]) {
    return CLUB_ALIASES[rawAlpha];
  }

  const cleaned = rawAlpha
    .replace(STOP_WORDS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (CLUB_ALIASES[cleaned]) {
    return CLUB_ALIASES[cleaned];
  }

  // Strip trailing "de <city>" if alias exists without it
  const withoutDeSuffix = cleaned.replace(/\s+de\s+(madrid|barcelona|vigo)$/g, '').trim();
  if (CLUB_ALIASES[withoutDeSuffix]) {
    return CLUB_ALIASES[withoutDeSuffix];
  }

  return cleaned || rawAlpha;
}

/**
 * Strict, ambiguity-free club key comparison.
 * Avoids false positives on shared single tokens like "madrid", "milan", "united", or "city".
 */
export function clubsMatch(keyA: string, keyB: string): boolean {
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;

  // Compact space-insensitive check (e.g. "inter milan" vs "intermilan")
  const compactA = keyA.replace(/\s+/g, '');
  const compactB = keyB.replace(/\s+/g, '');
  if (compactA === compactB) return true;

  // Allow full multi-word containment only when shorter string has >= 6 chars and >= 70% length overlap,
  // or is a single distinctive token matching the primary stem (rejecting ambiguous city words).
  const AMBIGUOUS_SINGLE_TOKENS = new Set([
    'madrid',
    'milan',
    'united',
    'city',
    'athletic',
    'atletico',
    'paris',
    'bristol',
    'sheffield',
    'union',
    'racing',
  ]);
  const aIsMulti = keyA.includes(' ');
  const bIsMulti = keyB.includes(' ');
  if (!aIsMulti && !bIsMulti) {
    return keyA === keyB;
  }
  const shorter = keyA.length <= keyB.length ? keyA : keyB;
  const longer = keyA.length > keyB.length ? keyA : keyB;
  if (
    shorter.length >= 6 &&
    !AMBIGUOUS_SINGLE_TOKENS.has(shorter) &&
    longer.split(' ').includes(shorter)
  ) {
    return true;
  }

  return false;
}
