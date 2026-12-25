/* Web3Forms: require hCaptcha and preserve the message if delivery is unconfirmed. */
(function () {
    'use strict';

    const form = document.getElementById('contactForm');
    if (!form) return;

    const email = form.elements.namedItem('email');
    const subject = form.elements.namedItem('inquiry_subject');
    const message = form.elements.namedItem('message');
    const status = document.getElementById('contactStatus');
    const submit = form.querySelector('[type="submit"]');
    const mailto = document.getElementById('mailtoBtn');
    let pending = false;

    function showStatus(text) {
        status.textContent = text;
    }

    function bytes(text) {
        return Uint8Array.from(atob(text), character => character.charCodeAt(0));
    }

    /* One address has a personal page. The site holds it only as an encrypted file, and the
       address itself is the key: neither can be read here or in the repository. For every
       other address nothing opens, and the normal page follows. */
    async function openPersonalPage(address) {
        const stop = new AbortController();
        const timeout = setTimeout(function () { stop.abort(); }, 8000);
        try {
            const response = await fetch('/special-thank-you/message.json', { signal: stop.signal });
            if (!response.ok) return false;
            const locked = await response.json();
            const base = await crypto.subtle.importKey('raw',
                new TextEncoder().encode(address.trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
            const key = await crypto.subtle.deriveKey(
                { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(locked.salt), iterations: locked.rounds },
                base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
            const page = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: bytes(locked.iv) }, key, bytes(locked.data));
            sessionStorage.setItem('personalPage', new TextDecoder().decode(page));
            return true;
        } catch (_) {
            return false; // Another address, no connection, or storage is blocked.
        } finally {
            clearTimeout(timeout);
        }
    }

    mailto.addEventListener('click', function () {
        const body = message.value.trim() + (email.value.trim() ? '\n\nSent by: ' + email.value.trim() : '');
        window.location.href = 'mailto:tunahandilercan@gmail.com?subject=' +
            encodeURIComponent(subject.value.trim()) + '&body=' + encodeURIComponent(body);
    });

    form.addEventListener('submit', async function (event) {
        event.preventDefault();
        if (pending) return;

        email.value = email.value.trim();
        subject.value = subject.value.trim();
        message.value = message.value.trim();
        if (!form.reportValidity()) return;
        if (form.elements.namedItem('botcheck').checked) {
            showStatus('Unable to send this message. Please use the email link instead.');
            return;
        }

        const captcha = form.elements.namedItem('h-captcha-response');
        pending = true;
        submit.disabled = true;
        submit.textContent = 'Verifying...';
        form.setAttribute('aria-busy', 'true');
        showStatus('Running the security check...');

        const controller = new AbortController();
        let timeout;
        try {
            let captchaToken = captcha ? captcha.value.trim() : '';
            if (!captchaToken) {
                if (!window.hcaptcha || typeof window.hcaptcha.execute !== 'function') {
                    showStatus('The security check is still loading. Please try again or use "Send via Email App".');
                    return;
                }
                try {
                    const verification = await window.hcaptcha.execute(undefined, { async: true });
                    captchaToken = verification && verification.response;
                } catch (_) {
                    showStatus('The security check was not completed. Please try again or use "Send via Email App".');
                    return;
                }
            }
            if (typeof captchaToken !== 'string' || !captchaToken.trim()) {
                showStatus('Please complete the security check before sending.');
                return;
            }
            submit.textContent = 'Sending...';
            showStatus('Sending your message...');
            timeout = setTimeout(function () { controller.abort(); }, 20000);
            const data = new FormData(form);
            data.set('h-captcha-response', captchaToken);
            data.set('replyto', email.value);
            data.set('source_url', window.location.origin + window.location.pathname);
            // Redirect only after we have checked the JSON response ourselves.
            data.delete('redirect');
            const response = await fetch(form.action, {
                method: 'POST',
                body: data,
                headers: { Accept: 'application/json' },
                signal: controller.signal
            });
            const result = await response.json();
            if (!response.ok || !result || result.success !== true) {
                const serviceMessage = result && (result.message || (result.body && result.body.message));
                const detail = typeof serviceMessage === 'string' ? serviceMessage.slice(0, 400) : '';
                showStatus('The service did not confirm your message. ' + detail +
                    ' Your text is still here. Please try later or use “Send via Email App”.');
                return;
            }

            // The message has arrived: from here on nothing may ask the visitor to send it again.
            clearTimeout(timeout);
            showStatus('Your message was accepted. Thank you!');
            const destination = await openPersonalPage(email.value) ? '/special-thank-you/' : '/thank-you/';
            window.location.assign(destination);
        } catch (_) {
            showStatus('We could not confirm delivery. Your text is still here. ' +
                'Please check your connection or use “Send via Email App”.');
        } finally {
            clearTimeout(timeout);
            // Tokens are single-use. Keep the user's text, but require a fresh challenge.
            if (captcha) captcha.value = '';
            try {
                if (window.hcaptcha && typeof window.hcaptcha.reset === 'function') window.hcaptcha.reset();
            } catch (_) { /* CAPTCHA reset must not hide the delivery result. */ }
            pending = false;
            submit.disabled = false;
            submit.textContent = 'Send Message';
            form.removeAttribute('aria-busy');
        }
    });
})();
