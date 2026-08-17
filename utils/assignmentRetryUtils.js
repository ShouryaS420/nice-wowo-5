export const getNextAssignmentRetryAt = (attempts = 0) => {
    const safeAttempts = Math.max(Number(attempts || 0), 0);

    const minutes =
        safeAttempts <= 1 ? 2 :
            safeAttempts === 2 ? 5 :
                safeAttempts === 3 ? 10 :
                    safeAttempts === 4 ? 20 :
                        30;

    return new Date(Date.now() + minutes * 60 * 1000);
};