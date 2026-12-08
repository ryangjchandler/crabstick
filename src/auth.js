// The password page's session cookie. The signing key comes from CRABSTICK_PASSWORD, so changing
// the password signs everyone out.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'crabstick_session';
const DAYS = 30;

const digest = (value) => createHash('sha256').update(value).digest();

export function passwordAuth(password) {
    const key = digest(`crabstick-session:${password}`);
    const sign = (value) => createHmac('sha256', key).update(value).digest('base64url');

    return {
        checkPassword: (given) => timingSafeEqual(digest(String(given ?? '')), digest(password)),

        hasSession(request) {
            const cookie = (request.headers.cookie ?? '').split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
            const [expires, signature] = (cookie?.slice(COOKIE.length + 1) ?? '').split('.');
            if (!expires || !signature || Number(expires) < Date.now()) return false;
            const expected = Buffer.from(sign(expires));
            const given = Buffer.from(signature);
            return given.length === expected.length && timingSafeEqual(given, expected);
        },

        sessionCookie(secure) {
            const expires = String(Date.now() + DAYS * 86_400_000);
            return `${COOKIE}=${expires}.${sign(expires)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86_400}${secure ? '; Secure' : ''}`;
        },

        clearCookie: () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    };
}
