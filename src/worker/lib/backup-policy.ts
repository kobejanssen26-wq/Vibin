/**
 * How fresh a back-up must be for a "safety back-up before a risky change" to be skipped: when someone gets access to the admin, a good
 * back-up of the last six hours is as good as a new one (the site also makes one every day by itself).
 */
export const SAFETY_MAX_AGE = 6 * 60 * 60;

/** Before a whole list is wiped, only a back-up of the last ten minutes counts as "just made". */
export const PURGE_MAX_AGE = 10 * 60;
