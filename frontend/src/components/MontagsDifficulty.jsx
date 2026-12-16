import { drawingDifficulties } from "../lib/montagsmaler";

export default function MontagsDifficulty({ difficulty }) {
  const info = drawingDifficulties[difficulty];
  return info ? <span className="montags-difficulty" data-difficulty={difficulty}>{info.label}</span> : null;
}
