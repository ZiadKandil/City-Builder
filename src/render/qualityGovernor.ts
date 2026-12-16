const PIXEL_RATIO_STEPS = [2, 1.75, 1.5, 1.3, 1.1];
const SLOW_FRAME_MILLISECONDS = 24;
const FAST_FRAME_MILLISECONDS = 15;
const SECONDS_BEFORE_STEPPING_DOWN = 2.5;
const SECONDS_BEFORE_STEPPING_UP = 12;
const FRAME_GAP_SMOOTHING = 0.08;
const LONGEST_COUNTED_GAP_MILLISECONDS = 100;

export class QualityGovernor {
  private stepIndex: number;
  private smoothedGapMs = 16;
  private slowSeconds = 0;
  private fastSeconds = 0;
  private settledAtLowest = false;

  constructor(private readonly deviceRatio: number, private readonly apply: (pixelRatio: number) => void) {
    this.stepIndex = PIXEL_RATIO_STEPS.findIndex((ratio) => ratio <= deviceRatio);
    if (this.stepIndex < 0) this.stepIndex = PIXEL_RATIO_STEPS.length - 1;
    this.apply(this.pixelRatio);
  }

  get pixelRatio(): number {
    return Math.min(this.deviceRatio, PIXEL_RATIO_STEPS[this.stepIndex]);
  }

  get averageFrameMs(): number {
    return this.smoothedGapMs;
  }

  recordFrame(gapMs: number): void {
    if (gapMs <= 0 || gapMs > LONGEST_COUNTED_GAP_MILLISECONDS) return;
    this.smoothedGapMs += (gapMs - this.smoothedGapMs) * FRAME_GAP_SMOOTHING;
    const seconds = gapMs / 1000;
    if (this.smoothedGapMs > SLOW_FRAME_MILLISECONDS) {
      this.slowSeconds += seconds;
      this.fastSeconds = 0;
    } else if (this.smoothedGapMs < FAST_FRAME_MILLISECONDS) {
      this.fastSeconds += seconds;
      this.slowSeconds = 0;
    } else {
      this.slowSeconds = 0;
      this.fastSeconds = 0;
    }
    if (this.slowSeconds > SECONDS_BEFORE_STEPPING_DOWN && this.stepIndex < PIXEL_RATIO_STEPS.length - 1) this.changeStep(1);
    else if (this.fastSeconds > SECONDS_BEFORE_STEPPING_UP && this.stepIndex > 0 && !this.settledAtLowest && PIXEL_RATIO_STEPS[this.stepIndex - 1] <= this.deviceRatio) this.changeStep(-1);
  }

  private changeStep(direction: 1 | -1): void {
    this.stepIndex += direction;
    if (this.stepIndex === PIXEL_RATIO_STEPS.length - 1) this.settledAtLowest = true;
    this.slowSeconds = 0;
    this.fastSeconds = 0;
    this.smoothedGapMs = 16;
    this.apply(this.pixelRatio);
  }
}
