import { useEffect, useState } from "react";

export default function useDrinkCountdown({ deadline, serverNow }) {
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((deadline - serverNow) / 1000)));
  useEffect(() => {
    const end = performance.now() + (deadline - serverNow);
    const update = () => setSeconds(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    update();
    const timer = setInterval(update, 200);
    return () => clearInterval(timer);
  }, [deadline, serverNow]);
  return seconds;
}
