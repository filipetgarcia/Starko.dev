// Words that change with the sport. A hockey club sees "face-off" and "rink", a basketball club
// "tip-off" and "court". The club picks its sport in Settings; pages read it per request.

import { requestSport } from "@/lib/tz"

export type Terms = {
  label: string
  kickoff: string // "Kick-off"
  kickoffs: string // "kick-offs"
  match: string // "match"
  matches: string
  matchday: string // "Matchday"
  ground: string // "pitch"
  side: string // "Pitchside"
}

export const SPORTS: Record<string, Terms> = {
  football: { label: "Football", kickoff: "Kick-off", kickoffs: "kick-offs", match: "match", matches: "matches", matchday: "Matchday", ground: "pitch", side: "Pitchside" },
  rugby: { label: "Rugby", kickoff: "Kick-off", kickoffs: "kick-offs", match: "match", matches: "matches", matchday: "Matchday", ground: "pitch", side: "Pitchside" },
  ice_hockey: { label: "Ice hockey", kickoff: "Face-off", kickoffs: "face-offs", match: "game", matches: "games", matchday: "Game day", ground: "rink", side: "Rinkside" },
  basketball: { label: "Basketball", kickoff: "Tip-off", kickoffs: "tip-offs", match: "game", matches: "games", matchday: "Game day", ground: "court", side: "Courtside" },
  handball: { label: "Handball", kickoff: "Throw-off", kickoffs: "throw-offs", match: "match", matches: "matches", matchday: "Matchday", ground: "court", side: "Courtside" },
  volleyball: { label: "Volleyball", kickoff: "First serve", kickoffs: "start times", match: "match", matches: "matches", matchday: "Matchday", ground: "court", side: "Courtside" },
  other: { label: "Another sport", kickoff: "Start", kickoffs: "start times", match: "event", matches: "events", matchday: "Event day", ground: "venue", side: "Venue" },
}

export const isSport = (s: string) => s in SPORTS

export function terms(sport: string = requestSport()): Terms {
  return SPORTS[sport] ?? SPORTS.football
}
