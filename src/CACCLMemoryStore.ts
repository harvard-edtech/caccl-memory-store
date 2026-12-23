// Import libs
import locks from 'locks';

// Import shared types
import CACCLStore from './CACCLStore';
import CACCLStoreValue from './CACCLStoreValue';

// Longest delay a timer can wait (about 24.8 days)
const MAX_TIMER_MS = 2147483647;

class CACCLMemoryStore implements CACCLStore {
  private primaryStore: Map<string, CACCLStoreValue>;
  private secondaryStore: Map<string, CACCLStoreValue>;
  private mutex: locks.Mutex;
  private swapIntervalMs: number;

  /**
   * Create a new memory store instance
   * @author Gabe Abrams
   * @param minLifespanSec the minimum number of seconds that the store will
   *   keep entries
   */
  constructor(minLifespanSec: number) {
    // Initialize state
    this.primaryStore = new Map<string, CACCLStoreValue>();
    this.secondaryStore = new Map<string, CACCLStoreValue>();
    this.mutex = locks.createMutex();

    // Rotate once per lifespan. An entry stays in the primary store until the
    // next rotation, then in the secondary store until the one after that, so
    // every entry lasts between one and two lifespans
    this.swapIntervalMs = minLifespanSec * 1000;

    // Start a swap process
    this.scheduleRotation(this.swapIntervalMs);
  }

  /**
   * Rotate the stores after a delay, then keep rotating once per lifespan.
   *   Timers can't wait longer than MAX_TIMER_MS (a longer delay fires right
   *   away), so long delays are split into several timers
   * @author Yuen Ler Chow
   * @param msUntilRotation the number of milliseconds until the next rotation
   */
  private scheduleRotation(msUntilRotation: number) {
    const waitMs = Math.min(msUntilRotation, MAX_TIMER_MS);
    setTimeout(
      () => {
        const msLeft = msUntilRotation - waitMs;
        if (msLeft > 0) {
          // Not time to rotate yet
          this.scheduleRotation(msLeft);
          return;
        }

        // Rotate and schedule the next rotation
        this.rotate();
        this.scheduleRotation(this.swapIntervalMs);
      },
      waitMs,
    );
  }

  /**
   * Rotate primary store and secondary store
   * @author Gabe Abrams
   */
  private async rotate() {
    this.mutex.lock(() => {
      this.secondaryStore = new Map<string, CACCLStoreValue>(this.primaryStore);
      this.primaryStore = new Map<string, CACCLStoreValue>();
      this.mutex.unlock();
    });
  }

  /**
   * Look up an entry in the store
   * @author Gabe Abrams
   * @param key the key to use in the lookup
   * @returns JSON value object
   */
  public async get(key: string): Promise<CACCLStoreValue | undefined> {
    // Look up in either store
    return (
      this.primaryStore.get(key)
      ?? this.secondaryStore.get(key)
      ?? undefined
    );
  }

  /**
   * Add/overwrite an entry in the store
   * @author Gabe Abrams
   * @param key the key to use for lookups
   * @param value JSON value object
   * @returns previously stored value if there was one
   */
  public async set(key: string, value: CACCLStoreValue): Promise<CACCLStoreValue | undefined> {
    return new Promise((resolve) => {
      // Set in primary store
      this.mutex.lock(() => {
        const prevValue = this.get(key);
        this.primaryStore.set(key, value);
        this.mutex.unlock();

        // Finish
        resolve(prevValue ?? undefined);
      });
    });
  }
}

export default CACCLMemoryStore;
