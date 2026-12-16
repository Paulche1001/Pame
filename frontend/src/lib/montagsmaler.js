export const drawingColors = [
  ["Schwarz", "#181818"], ["Rot", "#e53935"], ["Orange", "#fb8c00"], ["Gelb", "#fdd835"], ["Grün", "#43a047"],
  ["Blau", "#1e88e5"], ["Lila", "#8e24aa"], ["Braun", "#795548"], ["Weiß", "#ffffff"], ["Pink", "#ec407a"],
];
export const brushWidths = [0.005, 0.012, 0.025];
export const drawingDifficulties = {
  easy: { label: "Leicht", maxPoints: 3 },
  medium: { label: "Mittel", maxPoints: 4 },
  hard: { label: "Schwer", maxPoints: 5 },
};
export function drawingTime(seconds) {
  const value = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
