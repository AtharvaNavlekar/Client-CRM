// Deterministic color assignment for team members based on name/initials
// Ensures exact same color appears consistently across Leads, Dashboard, Leaderboard, etc.

const COLOR_PALETTE = [
  { bg: 'bg-[#00695C]', text: 'text-white', border: 'border-[#004F46]', hex: '#00695C' },
  { bg: 'bg-blue-700', text: 'text-white', border: 'border-blue-800', hex: '#1d4ed8' },
  { bg: 'bg-purple-700', text: 'text-white', border: 'border-purple-800', hex: '#7e22ce' },
  { bg: 'bg-amber-800', text: 'text-white', border: 'border-amber-900', hex: '#92400e' },
  { bg: 'bg-rose-700', text: 'text-white', border: 'border-rose-800', hex: '#be123c' },
  { bg: 'bg-teal-700', text: 'text-white', border: 'border-teal-800', hex: '#0f766e' },
  { bg: 'bg-indigo-700', text: 'text-white', border: 'border-indigo-800', hex: '#4338ca' },
  { bg: 'bg-cyan-800', text: 'text-white', border: 'border-cyan-900', hex: '#155e75' },
  { bg: 'bg-orange-800', text: 'text-white', border: 'border-orange-900', hex: '#9a3412' },
  { bg: 'bg-pink-700', text: 'text-white', border: 'border-pink-800', hex: '#be185d' }
];

export function getInitials(name: string): string {
  if (!name) return 'DP';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getAvatarColor(name: string): { bg: string; text: string; border: string; hex: string } {
  if (!name) return COLOR_PALETTE[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % COLOR_PALETTE.length;
  return COLOR_PALETTE[index];
}
