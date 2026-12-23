import { MatchRecord, TeamInfo } from '../types.js';

export const TEAM_INDIA_TITANS: TeamInfo = {
  name: 'Mumbai Mavericks',
  shortName: 'MUM',
  color: '#0EA5E9',
  accent: '#F59E0B',
  squad: [
    { id: 'mum-1', name: 'R. Sharma', shortName: 'Rohit', role: 'BAT', battingStyle: 'RHB' },
    { id: 'mum-2', name: 'Y. Jaiswal', shortName: 'Jaiswal', role: 'BAT', battingStyle: 'LHB' },
    { id: 'mum-3', name: 'S. Yadav', shortName: 'SKY', role: 'BAT', battingStyle: 'RHB' },
    { id: 'mum-4', name: 'T. Varma', shortName: 'Tilak', role: 'BAT', battingStyle: 'LHB' },
    { id: 'mum-5', name: 'I. Kishan', shortName: 'Ishan', role: 'WK', battingStyle: 'LHB' },
    { id: 'mum-6', name: 'H. Pandya', shortName: 'Hardik', role: 'AR', battingStyle: 'RHB', bowlingStyle: 'RFM' },
    { id: 'mum-7', name: 'N. Wadhera', shortName: 'Nehal', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'OB' },
    { id: 'mum-8', name: 'R. Chahar', shortName: 'Chahar', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'LB' },
    { id: 'mum-9', name: 'J. Bumrah', shortName: 'Bumrah', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'RF' },
    { id: 'mum-10', name: 'T. Boult', shortName: 'Boult', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'LFM' },
    { id: 'mum-11', name: 'A. Madhwal', shortName: 'Madhwal', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'RFM' },
  ],
};

export const TEAM_BANGALORE_BLITZ: TeamInfo = {
  name: 'Bengaluru Strikers',
  shortName: 'BLR',
  color: '#EF4444',
  accent: '#FBBF24',
  squad: [
    { id: 'blr-1', name: 'V. Kohli', shortName: 'Kohli', role: 'BAT', battingStyle: 'RHB' },
    { id: 'blr-2', name: 'P. Salt', shortName: 'Salt', role: 'WK', battingStyle: 'RHB' },
    { id: 'blr-3', name: 'R. Patidar', shortName: 'Patidar', role: 'BAT', battingStyle: 'RHB' },
    { id: 'blr-4', name: 'L. Livingstone', shortName: 'Livi', role: 'AR', battingStyle: 'RHB', bowlingStyle: 'LB' },
    { id: 'blr-5', name: 'J. Sharma', shortName: 'Jitesh', role: 'BAT', battingStyle: 'RHB' },
    { id: 'blr-6', name: 'K. Pandya', shortName: 'Krunal', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'SLA' },
    { id: 'blr-7', name: 'T. David', shortName: 'David', role: 'AR', battingStyle: 'RHB', bowlingStyle: 'OB' },
    { id: 'blr-8', name: 'B. Kumar', shortName: 'Bhuvi', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'RFM' },
    { id: 'blr-9', name: 'J. Hazlewood', shortName: 'Hazel', role: 'BOWL', battingStyle: 'LHB', bowlingStyle: 'RFM' },
    { id: 'blr-10', name: 'Y. Dayal', shortName: 'Dayal', role: 'BOWL', battingStyle: 'LHB', bowlingStyle: 'LFM' },
    { id: 'blr-11', name: 'S. Sharma', shortName: 'Suyash', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'LB' },
  ],
};

export const TEAM_CHENNAI_KINGS: TeamInfo = {
  name: 'Chennai Royals',
  shortName: 'CHE',
  color: '#F59E0B',
  accent: '#1D4ED8',
  squad: [
    { id: 'che-1', name: 'R. Gaikwad', shortName: 'Ruturaj', role: 'BAT', battingStyle: 'RHB' },
    { id: 'che-2', name: 'D. Conway', shortName: 'Conway', role: 'BAT', battingStyle: 'LHB' },
    { id: 'che-3', name: 'R. Ravindra', shortName: 'Rachin', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'SLA' },
    { id: 'che-4', name: 'S. Dube', shortName: 'Dube', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'RM' },
    { id: 'che-5', name: 'MS Dhoni', shortName: 'Dhoni', role: 'WK', battingStyle: 'RHB' },
    { id: 'che-6', name: 'R. Jadeja', shortName: 'Jadeja', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'SLA' },
    { id: 'che-7', name: 'S. Curran', shortName: 'Curran', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'LFM' },
    { id: 'che-8', name: 'R. Ashwin', shortName: 'Ashwin', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'OB' },
    { id: 'che-9', name: 'M. Pathirana', shortName: 'Pathirana', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'RF' },
    { id: 'che-10', name: 'K. Ahmed', shortName: 'Khaleel', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'LFM' },
    { id: 'che-11', name: 'N. Ahmad', shortName: 'Noor', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'LWS' },
  ],
};

export const TEAM_HYDERABAD_SUNS: TeamInfo = {
  name: 'Hyderabad Blaze',
  shortName: 'HYD',
  color: '#F97316',
  accent: '#18181B',
  squad: [
    { id: 'hyd-1', name: 'T. Head', shortName: 'Head', role: 'BAT', battingStyle: 'LHB' },
    { id: 'hyd-2', name: 'A. Sharma', shortName: 'Abhishek', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'SLA' },
    { id: 'hyd-3', name: 'I. Pathan', shortName: 'Nitish', role: 'BAT', battingStyle: 'RHB' },
    { id: 'hyd-4', name: 'H. Klaasen', shortName: 'Klaasen', role: 'WK', battingStyle: 'RHB' },
    { id: 'hyd-5', name: 'A. Samad', shortName: 'Samad', role: 'BAT', battingStyle: 'RHB' },
    { id: 'hyd-6', name: 'P. Cummins', shortName: 'Cummins', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'RF' },
    { id: 'hyd-7', name: 'S. Ahmed', shortName: 'Shahbaz', role: 'AR', battingStyle: 'LHB', bowlingStyle: 'SLA' },
    { id: 'hyd-8', name: 'M. Shami', shortName: 'Shami', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'RFM' },
    { id: 'hyd-9', name: 'H. Patel', shortName: 'Harshal', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'RFM' },
    { id: 'hyd-10', name: 'A. Zampa', shortName: 'Zampa', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'LB' },
    { id: 'hyd-11', name: 'J. Unadkat', shortName: 'Unadkat', role: 'BOWL', battingStyle: 'RHB', bowlingStyle: 'LFM' },
  ],
};

export function createSeedMatches(): MatchRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo',
      title: 'Mumbai Mavericks vs Bengaluru Strikers',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T20',
      maxOvers: 20,
      teamA: TEAM_INDIA_TITANS,
      teamB: TEAM_BANGALORE_BLITZ,
      status: 'live',
      currentCycle: 1,
      currentInnings: 1,
      lastSeq: 0,
      autoSimulate: true,
      updatedAt: now,
    },
    {
      id: 't5-blitz',
      title: 'Chennai Royals vs Hyderabad Blaze (Super-5 Blitz)',
      venue: 'MA Chidambaram Stadium, Chennai',
      format: 'T5 Blitz',
      maxOvers: 5,
      teamA: TEAM_CHENNAI_KINGS,
      teamB: TEAM_HYDERABAD_SUNS,
      status: 'live',
      currentCycle: 1,
      currentInnings: 1,
      lastSeq: 0,
      autoSimulate: true,
      updatedAt: now,
    },
  ];
}
