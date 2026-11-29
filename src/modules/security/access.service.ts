export function isTestUserAllowed(
    userId: number | undefined,
    allowedUserId: string | undefined
): boolean {
    if (!allowedUserId || !userId) {
        return false;
    }

    return String(userId) === allowedUserId.trim();
}