// Reference guidance for each flow stage, shown beside a note in the side pane.
// text: what the stage is about; why: why it matters; signal: what counts as a real signal.
// outcomes: where each result leads. `next` is a stage id of the same flow; an outcome that
// sends the reader to another flow (or to no stage) has no `next`.
export const FLOW_GUIDANCE = {
  decode: {
    encoded: {
      text: 'You found a suspicious string: uryyb. It may be encoded rather than plain text.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Try decoding',
          next: 'decode'
        }
      ]
    },
    decode: {
      text: 'Start with simple decoding checks. Try ROT, Base64, or the URL Encoder/Decoder tool and see whether the string becomes readable.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'result'
        }
      ]
    },
    result: {
      text: 'Note which result best matches what you observed from the decoder.',
      why: 'Selecting an accurate decoder outcome prevents false positives and points you to the right verification path.',
      signal: 'Readable output that is reproducible with the same transform and remains meaningful in surrounding context.',
      outcomes: [
        {
          when: 'Readable text',
          next: 'success'
        },
        {
          when: 'Still encoded',
          next: 'decode',
          note: 'The output still looks encoded. Try another simple decoder and compare the result.'
        },
        {
          when: 'Random output',
          next: 'decode',
          note: 'The output looks random. That usually means the wrong decoder or the wrong input format, so try another decoder next.'
        }
      ]
    },
    success: {
      text: 'You decoded the string (hello) and now have a useful value. Next, check where that value appears in the page flow, input handling, or validation logic.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: []
    }
  },
  jwt: {
    'jwt-discovered': {
      text: 'You found a JWT in a cookie, header, or URL. Choose the attack path that best matches the header and the implementation hints you have so far.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Start with alg:none / unsigned token',
          next: 'inspect-claims'
        },
        {
          when: 'Start with weak HMAC secret',
          next: 'inspect-claims'
        },
        {
          when: 'Start with key confusion / kid abuse',
          next: 'inspect-claims'
        }
      ]
    },
    'inspect-claims': {
      text: 'If you started with "Start with key confusion / kid abuse": Inspect alg, kid, and key identifiers to see whether the implementation could accept a mismatched key type or attacker-controlled key lookup. Capture the original header and payload before changing claims so you can compare access decisions cleanly. If you started with "Start with alg:none / unsigned token": Confirm whether the token header already hints at alg:none or whether the server trusts unsigned tokens when the signature is removed. Capture the original header and payload before changing claims so you can compare access decisions cleanly. If you started with "Start with weak HMAC secret": Inspect the signing algorithm, issuer, and claim structure so you can judge whether an HMAC secret attack is realistic and worth cracking. Capture the original header and payload before changing claims so you can compare access decisions cleanly.',
      why: 'JWT weaknesses are only meaningful when the token structure, algorithm choice, and trust assumptions are understood first.',
      signal: 'Header, claims, and signature details clearly indicate what attack class is realistic for this token.',
      outcomes: [
        {
          next: 'test-attacks'
        }
      ]
    },
    'test-attacks': {
      text: 'Replay the modified token and compare authorization outcomes. Choose the best summary of what actually happened.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Forged token was accepted',
          next: 'forge-token'
        },
        {
          when: 'Claims changed behavior partially',
          next: 'forge-token'
        },
        {
          when: 'Server rejected the tampered token',
          next: 'next-step',
          note: 'Token validation appears robust for this attack vector. Try key confusion, kid injection, or check whether a different endpoint accepts unsigned tokens.'
        }
      ]
    },
    'forge-token': {
      text: 'If the result was "Forged token was accepted": You have a token the server accepts. Keep the forged claims minimal so you can prove the trust boundary break without muddying the result. Otherwise: You have partial trust in tampered claims. Build the smallest token change that demonstrates an authorization difference.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'confirm-access'
        }
      ]
    },
    'confirm-access': {
      text: 'If the result was "Forged token was accepted": Use the forged token against a protected endpoint and confirm exactly what new role, tenant, or data access it unlocks. Otherwise: Validate which claims are trusted server-side and which ones were ignored so the finding stays precise.',
      why: 'Forged tokens matter only if the server accepts them and changes authorization decisions.',
      signal: 'A modified token repeatedly grants access, role changes, or data exposure that the original token should not allow.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document the signing algorithm, tested attack vectors, and whether claim manipulation affected server-side authorization decisions.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Server rejected the tampered token": Record the tested JWT attack paths and move on to alternate weaknesses like claim leakage, token reuse, or endpoint-specific trust issues. Otherwise: Document the accepted token structure, the changed claims, and the exact server-side decision that proves broken trust in the JWT.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  xxe: {
    'xml-input-found': {
      text: 'You found XML being parsed. Start by confirming that the parser accepts a DOCTYPE or external entity declaration at all.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Inject external entity declaration',
          next: 'inject-entity'
        }
      ]
    },
    'inject-entity': {
      text: 'Use a harmless entity first so you can tell whether the parser resolves entities before you escalate to file reads or outbound fetches.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test local file read',
          next: 'test-file-read'
        }
      ]
    },
    'test-file-read': {
      text: 'Try controlled reads like /etc/hostname or a known application file before targeting anything sensitive.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Escalate to SSRF / external DTD',
          next: 'test-ssrf-dtd'
        }
      ]
    },
    'test-ssrf-dtd': {
      text: 'If direct file output is suppressed, pivot to external DTD loading or secondary fetches that can still confirm parser reachability.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Check out-of-band exfiltration',
          next: 'oob-exfil'
        }
      ]
    },
    'oob-exfil': {
      text: 'Choose the strongest signal produced by your XXE payloads.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Local file content was read',
          next: 'confirm-xxe',
          note: 'File read confirmed. Escalate to /etc/shadow, application config files, and SSH keys. Test whether the same entity works for SSRF.'
        },
        {
          when: 'Out-of-band callback received',
          next: 'confirm-xxe',
          note: 'OOB callback received. The parser is reaching your server. Now chain with file read via parameter entities to exfiltrate content.'
        },
        {
          when: 'No visible output yet',
          next: 'next-step',
          note: 'No visible output yet. The parser may still be vulnerable but output is suppressed. Try OOB techniques or error-based extraction.'
        }
      ]
    },
    'confirm-xxe': {
      text: 'If the result was "Local file content was read": Confirm the file read with the same payload twice, then scope which parser input types and endpoints are affected. Otherwise: Confirm the OOB signal belongs to the XML parser path you targeted and not to a separate background fetch.',
      why: 'XXE becomes actionable when entity resolution proves file access, outbound requests, or data exfiltration.',
      signal: 'Controlled entity payloads consistently trigger file reads, OOB callbacks, or internal fetch behavior.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document every payload variant tested, server responses, and any OOB interaction received. Note which XML parsers and content types were tested.'
        }
      ]
    },
    'next-step': {
      text: 'Keep the payload history, content types tested, and parser behavior together so the finding is easy to reproduce later.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  ssrf: {
    'url-param-found': {
      text: 'You found a server-side URL or host input. Begin with low-risk loopback targets to prove the server is making the request.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Probe loopback / localhost',
          next: 'probe-loopback'
        }
      ]
    },
    'probe-loopback': {
      text: 'Compare response size, status, and timing against a benign external host so you can tell whether loopback access is real.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Probe cloud metadata',
          next: 'probe-cloud-metadata'
        }
      ]
    },
    'probe-cloud-metadata': {
      text: 'Move to metadata endpoints only after confirming the server performs the request, and keep the request read-only where possible.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Scan internal hosts',
          next: 'internal-host-scan'
        }
      ]
    },
    'internal-host-scan': {
      text: 'Summarize what your SSRF payloads actually reached.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Cloud metadata responded',
          next: 'confirm-ssrf',
          note: 'Cloud metadata read confirmed. Extract IAM credentials or role information immediately and assess blast radius before further testing.'
        },
        {
          when: 'Internal host was reachable',
          next: 'confirm-ssrf',
          note: 'Internal host reached. Map additional ports and services on the same host, then pivot to adjacent internal IPs to scope the network access.'
        },
        {
          when: 'OOB callback confirmed SSRF',
          next: 'confirm-ssrf',
          note: 'OOB callback received. The server is making requests to your host. Escalate to internal IP probing and cloud metadata endpoints to maximize impact.'
        },
        {
          when: 'Requests looked blocked',
          next: 'next-step',
          note: 'No direct response yet. Try DNS rebinding, URL redirect chains, and protocol-specific payloads (gopher://, file://) if the parameter accepts them.'
        }
      ]
    },
    'confirm-ssrf': {
      text: 'If the result was "Cloud metadata responded": Confirm the same metadata path and capture only the minimum proof needed to show server-side access. If the result was "Internal host was reachable": Confirm which host or port was reachable and whether the same SSRF primitive works on adjacent internal targets. Otherwise: Confirm the OOB interaction with the same payload and note which schemes, redirects, or DNS variants were required.',
      why: 'SSRF severity depends on what the server can reach, not just whether a URL parameter exists.',
      signal: 'Loopback, internal hosts, metadata endpoints, or OOB targets are reachable in a repeatable way.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document all tested targets, response timing/size deltas, and any OOB interactions. Note which URL schemas and bypass techniques were attempted.'
        }
      ]
    },
    'next-step': {
      text: 'Document every target tested, the evidence that proved server-side reachability, and any protocol or redirect tricks required.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  cors: {
    'cors-headers-observed': {
      text: 'Start with the simplest header checks first so you know whether wildcard, null origin, or reflection is worth deeper work.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test wildcard policy',
          next: 'test-wildcard'
        }
      ]
    },
    'test-wildcard': {
      text: 'Check whether the server allows broad origins and whether credentials are involved before moving to more specific origin probes.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Test null origin',
          next: 'test-null-origin'
        }
      ]
    },
    'test-null-origin': {
      text: 'A null origin can be surprisingly exploitable from sandboxed or file-based contexts, so compare it directly with a normal attacker origin.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Test origin reflection',
          next: 'test-reflection'
        }
      ]
    },
    'test-reflection': {
      text: 'Choose the strongest CORS behavior you confirmed.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Credentialed response leaked cross-origin',
          next: 'confirm-cors',
          note: 'Credentialed CORS leak confirmed. The server reflects your origin and allows credentials, so authenticated responses are accessible cross-origin. Document with a PoC HTML page.'
        },
        {
          when: 'Origin reflected without credentials',
          next: 'confirm-cors',
          note: 'Origin reflected without credentials. Check whether the response body contains user-specific data. Without Allow-Credentials: true, exploitability depends on endpoint sensitivity.'
        },
        {
          when: 'Null origin was accepted',
          next: 'confirm-cors',
          note: 'Null origin accepted. This is exploitable from a sandboxed iframe. Build a PoC and confirm whether credentials are also allowed.'
        },
        {
          when: 'No meaningful issue found',
          next: 'next-step',
          note: 'No obvious misconfiguration. Try subdomain-based origin variations and confirm whether any pre-flight OPTIONS responses expose weaknesses.'
        }
      ]
    },
    'confirm-cors': {
      text: 'If the result was "Credentialed response leaked cross-origin": Build a minimal proof page that shows authenticated data is readable cross-origin under the same header conditions. If the result was "Origin reflected without credentials": Confirm whether the reflected origin actually exposes sensitive content or if it is noisy but low impact. Otherwise: Confirm the null-origin acceptance path and whether credentials or sensitive data are also exposed.',
      why: 'CORS findings are only high value when the misconfiguration actually exposes authenticated or sensitive responses cross-origin.',
      signal: 'The tested origin receives the target response under the same header conditions across repeated requests.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document all origin values tested, server responses, and whether credentials were allowed. Note endpoints where CORS headers were absent.'
        }
      ]
    },
    'next-step': {
      text: 'Record the exact origins, headers, and credential mode used for each test so the CORS behavior is unambiguous.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  oauth: {
    'oauth-flow-found': {
      text: 'Map the flow first so you know which endpoints, parameters, and redirect targets are actually in play.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Map endpoints and parameters',
          next: 'map-endpoints'
        }
      ]
    },
    'map-endpoints': {
      text: 'Capture authorize, callback, token exchange, and logout behavior before changing any parameters.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test state handling',
          next: 'test-state-param'
        }
      ]
    },
    'test-state-param': {
      text: 'Check whether state is present, unique, and validated server-side when the callback is replayed or tampered with.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Test redirect URI validation',
          next: 'test-redirect-uri'
        }
      ]
    },
    'test-redirect-uri': {
      text: 'Try partial matches, open-redirect pivots, alternate subdomains, or encoded variants to see what the server really accepts.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Test authorization code reuse',
          next: 'test-code-reuse'
        }
      ]
    },
    'test-code-reuse': {
      text: 'Choose the strongest OAuth weakness you confirmed.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Redirect URI bypass worked',
          next: 'confirm-oauth',
          note: 'Redirect URI bypass confirmed. The server accepted a manipulated redirect target. Capture the authorization code delivered to your endpoint and attempt token exchange.'
        },
        {
          when: 'State validation was bypassed',
          next: 'confirm-oauth',
          note: 'State parameter missing or not validated. This enables CSRF on the callback endpoint. Test whether an attacker can force-link their account to a victim session.'
        },
        {
          when: 'Authorization code was reusable',
          next: 'confirm-oauth',
          note: 'Authorization code accepted on second exchange. RFC 6749 requires codes to be single-use. Document both requests and verify whether previously issued tokens were revoked.'
        },
        {
          when: 'No meaningful issue found',
          next: 'next-step',
          note: 'No obvious weakness found. Check for token leakage in Referer headers, fragment vs. query parameter handling, and implicit flow token exposure in browser history.'
        }
      ]
    },
    'confirm-oauth': {
      text: 'If the result was "Redirect URI bypass worked": Confirm the final attacker-controlled redirect target and whether you can receive a real authorization artifact there. If the result was "State validation was bypassed": Confirm whether the broken state handling leads to account linking, forced login, or another real victim impact. Otherwise: Confirm that the same authorization code is accepted twice and whether token revocation happens correctly afterward.',
      why: 'OAuth bugs are impactful when they let an attacker steal codes, force-link accounts, or replay authorization artifacts.',
      signal: 'Manipulated state, redirect URI, or authorization code handling produces a reproducible auth flow break.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document the full OAuth flow map, every parameter tested, and server behavior. Include token lifetime and refresh token handling observations.'
        }
      ]
    },
    'next-step': {
      text: 'Keep the full request/redirect chain together so the OAuth break can be replayed exactly as observed.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  privesc: {
    'low-priv-access': {
      text: 'Start from the role you legitimately have, then map what higher-privilege states or objects should be off limits.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Enumerate roles and boundaries',
          next: 'enumerate-roles'
        }
      ]
    },
    'enumerate-roles': {
      text: 'List visible roles, admin-only features, and object ownership patterns so you can test both horizontal and vertical movement deliberately.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test horizontal movement',
          next: 'test-horizontal'
        }
      ]
    },
    'test-horizontal': {
      text: 'Replay requests against another user’s objects first, then escalate to admin-only routes if ownership checks look weak.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Test vertical escalation',
          next: 'test-vertical'
        }
      ]
    },
    'test-vertical': {
      text: 'Choose the clearest privilege-boundary result you confirmed.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Reached a higher-privilege role',
          next: 'confirm-escalation',
          note: 'Vertical escalation confirmed. You reached a higher privilege context. Document the exact endpoint, the role assumed, and all functions accessible that should be restricted to admins.'
        },
        {
          when: 'Accessed another user’s data',
          next: 'confirm-escalation',
          note: 'Horizontal escalation confirmed. You accessed another user\'s resource using a predictable or guessable reference. Test additional object types and assess the full data exposure scope.'
        },
        {
          when: 'No escalation found yet',
          next: 'next-step',
          note: 'No direct escalation found. Check for role parameters in request bodies, admin endpoints with inconsistent enforcement, and mass assignment vulnerabilities.'
        }
      ]
    },
    'confirm-escalation': {
      text: 'If the result was "Reached a higher-privilege role": Confirm which admin or elevated actions are reachable and keep the proof minimal so the access change is undeniable. Otherwise: Confirm that the object access works across more than one resource type so the scope is clear.',
      why: 'Privilege escalation claims require clear proof of crossing a role or ownership boundary.',
      signal: 'A lower-privileged context repeatedly gains access to higher-privileged data or admin-only actions.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document all tested endpoints, role parameters, and enforcement behavior. Note whether privilege checks are enforced server-side or rely on client-side role hints.'
        }
      ]
    },
    'next-step': {
      text: 'Document the original role, the forbidden target, and the exact request delta that crossed the privilege boundary.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  crypto: {
    'hash-found': {
      text: 'Start by deciding whether the artifact is really a hash, an encoded blob, or encrypted data before you waste time cracking the wrong thing.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Identify the type',
          next: 'identify-type'
        }
      ]
    },
    'identify-type': {
      text: 'Check length, alphabet, prefixes, and surrounding context to narrow the artifact down to a realistic set of algorithms.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Check known lists / databases',
          next: 'check-known-list'
        }
      ]
    },
    'check-known-list': {
      text: 'Try fast wins first: public hash databases, challenge writeups, and whether the same artifact already appears elsewhere in your notes.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Move to wordlist cracking',
          next: 'wordlist-crack'
        }
      ]
    },
    'wordlist-crack': {
      text: 'Use a targeted list tied to the environment, app name, usernames, and common password patterns before switching to broader attacks.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Review rainbow-table / final result',
          next: 'rainbow-table'
        }
      ]
    },
    'rainbow-table': {
      text: 'Choose the most accurate summary of your crypto analysis so far.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Plaintext was recovered',
          next: 'result',
          note: 'Plaintext recovered. Validate the credential against the application immediately. Document the hash type, cracking method, and time-to-crack for the report.'
        },
        {
          when: 'Algorithm identified but not cracked',
          next: 'result',
          note: 'Algorithm identified. If unsalted or weakly salted, proceed with targeted wordlist attacks. If bcrypt or Argon2, assess the cost factor before attempting a crack.'
        },
        {
          when: 'Still inconclusive',
          next: 'next-step',
          note: 'Identification inconclusive. Try hash-identifier or haiti for broader algorithm coverage. Consider whether the value may be encoded rather than hashed.'
        }
      ]
    },
    result: {
      text: 'If the result was "Plaintext was recovered": You recovered plaintext from the artifact. Validate why it matters in the target context before broadening the claim. Otherwise: You identified the algorithm or narrowed the artifact down, which is enough to guide the next decision even if no plaintext was recovered yet.',
      why: 'Crypto analysis is valuable when the artifact is identified accurately and recovery attempts are tied to real risk.',
      signal: 'You can name the algorithm confidently, or recover plaintext in a way that is reproducible and security-relevant.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document the artifact, all identification and cracking attempts, tools used, and outcomes. Note algorithm strength and whether salt was present.'
        }
      ]
    },
    'next-step': {
      text: 'Record the artifact, identification path, cracking method, and whether the recovered value changed access or understanding.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  race: {
    'state-action-found': {
      text: 'Pick an action where duplicate execution would matter — purchases, balance changes, coupon redemption, seat booking, or limit checks are ideal.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Baseline the normal behavior',
          next: 'baseline'
        }
      ]
    },
    baseline: {
      text: 'Send the action sequentially first so you know what the correct server-side enforcement looks like before racing it.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Send concurrent requests',
          next: 'concurrent-requests'
        }
      ]
    },
    'concurrent-requests': {
      text: 'Use the same request set with tight timing and keep the count small enough that you can still reason about the outcomes.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Compare the outcomes',
          next: 'compare-outcomes'
        }
      ]
    },
    'compare-outcomes': {
      text: 'Choose the strongest race signal from the concurrent run.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Logic flaw confirmed',
          next: 'confirm-race',
          note: 'Race condition confirmed. The concurrent requests produced an outcome that violates the intended business logic. Document the request count, timing method, and exact impact for the report.'
        },
        {
          when: 'Outcome was inconsistent',
          next: 'confirm-race',
          note: 'Inconsistent outcome observed. A real race window likely exists but timing needs refinement. Try HTTP/2 last-byte synchronization via Turbo Intruder for more reliable triggering.'
        },
        {
          when: 'No race observed',
          next: 'next-step',
          note: 'No anomaly detected. The enforcement appears atomic. Consider whether the constraint is checked server-side or enforced at the database level with transactions.'
        }
      ]
    },
    'confirm-race': {
      text: 'If the result was "Logic flaw confirmed": Repeat the exact timing technique to prove the business rule can be broken on demand, not just once. Otherwise: Refine the timing method and request count until you can tell whether the issue is real or just noisy concurrency.',
      why: 'Race findings matter when concurrency breaks business rules, not just when timing looks noisy.',
      signal: 'Parallel requests deterministically produce duplicate actions, limit bypasses, or inconsistent protected state.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document the action tested, concurrency approach, observed outcomes, and whether server-side or DB-level enforcement was inferred.'
        }
      ]
    },
    'next-step': {
      text: 'Capture the baseline behavior, concurrency method, and the exact broken business rule so the race is easy to explain.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  xss: {
    'reflection-found': {
      text: 'Choose whether the first lead is reflected, stored, or DOM-based XSS so the next tests stay focused. If you started with "Focus on reflected XSS": You are currently focusing on the reflected angle. Keep the source and sink pair explicit before moving on. If you started with "Focus on stored XSS": You are currently focusing on the stored angle. Keep the source and sink pair explicit before moving on. If you started with "Focus on DOM-based XSS": You are currently focusing on the dom angle. Keep the source and sink pair explicit before moving on.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Focus on reflected XSS',
          next: 'reflection-found'
        },
        {
          when: 'Focus on stored XSS',
          next: 'reflection-found'
        },
        {
          when: 'Focus on DOM-based XSS',
          next: 'reflection-found'
        },
        {
          next: 'identify-context'
        }
      ]
    },
    'identify-context': {
      text: 'Work out whether the payload lands in HTML, an attribute, JavaScript, or a URL context before picking bypass payloads.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test stored / DOM variants',
          next: 'test-stored',
          note: 'Test both stored (persisted across requests) and DOM-based (client-side source-to-sink) variants in addition to reflected.'
        }
      ]
    },
    'test-stored': {
      text: 'Check whether the payload persists across requests, reaches another user, or flows through client-side sinks after page load.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Move to filter bypass',
          next: 'bypass-filters',
          note: 'Try alternate encoding, tag/attribute permutations, and event handler injection if simple payloads are blocked.'
        }
      ]
    },
    'bypass-filters': {
      text: 'Choose the strongest XSS signal you confirmed.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Script executed in the browser',
          next: 'confirm-xss',
          note: 'Script executed. Confirm the context (reflected, stored, DOM) and document the injection point, payload, and impact for reporting.'
        },
        {
          when: 'Filter was bypassed',
          next: 'confirm-xss',
          note: 'Filter bypassed. Confirm that the bypass produces actual script execution in the browser before reporting.'
        },
        {
          when: 'DOM sink was identified',
          next: 'confirm-xss',
          note: 'DOM sink identified. Trace the full source-to-sink data flow in DevTools and attempt a working PoC through the identified source.'
        },
        {
          when: 'No exploit path yet',
          next: 'next-step',
          note: 'No XSS found yet. Check for alternate injection points, different request parameters, or POST body fields that may reflect into the response.'
        }
      ]
    },
    'confirm-xss': {
      text: 'If the result was "Script executed in the browser": Lock the payload down to the smallest working version and confirm the exact context where it executes. If the result was "Filter was bypassed": Confirm that the bypass leads to real execution, not just unusual rendering or HTML injection. Otherwise: Trace the source and sink with enough detail that another tester can reproduce the same exploit path.',
      why: 'XSS is only defensible when the browser executes attacker-controlled script or a sink is shown to be exploitable.',
      signal: 'A payload reliably executes, or a verified source-to-sink path supports a working exploit path.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document all reflection points tested, payloads used, context identified, and whether execution was achievable or blocked by CSP or encoding.'
        }
      ]
    },
    'next-step': {
      text: 'Record the source, sink, payload, browser context, and whether CSP or encoding changed exploitability.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  csrf: {
    'state-action-found': {
      text: 'Choose a high-value state-changing action first so the CSRF proof is easy to reason about and worth testing. If you started with "Focus on profile / account change": You are focusing on a profile-change action. Confirm it changes state before building a cross-origin test. If you started with "Focus on money / purchase action": You are focusing on a transaction action. Confirm it changes state before building a cross-origin test. If you started with "Focus on admin-style action": You are focusing on a admin-action action. Confirm it changes state before building a cross-origin test.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Focus on profile / account change',
          next: 'state-action-found'
        },
        {
          when: 'Focus on money / purchase action',
          next: 'state-action-found'
        },
        {
          when: 'Focus on admin-style action',
          next: 'state-action-found'
        },
        {
          next: 'check-tokens',
          note: 'Check whether CSRF tokens are present, bound to the session, single-use, and actually validated server-side.'
        }
      ]
    },
    'check-tokens': {
      text: 'See whether CSRF tokens exist, whether they are bound to the session, and whether the server really rejects missing or swapped values.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test SameSite behavior',
          next: 'test-samesite',
          note: 'Check SameSite cookie attributes on all session cookies. Lax blocks most CSRF; None with Secure allows cross-origin cookies.'
        }
      ]
    },
    'test-samesite': {
      text: 'Check whether cookie policy alone blocks the forged request path, or whether the action still works under realistic browser conditions.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Craft a CSRF PoC',
          next: 'craft-poc',
          note: 'Build an HTML form PoC that submits the forged request from a cross-origin page. Use Burp Suite’s CSRF PoC generator or craft manually.'
        }
      ]
    },
    'craft-poc': {
      text: 'Choose the clearest outcome from your CSRF proof-of-concept attempts.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Cross-origin PoC succeeded',
          next: 'confirm-csrf',
          note: 'CSRF PoC succeeded. Confirm the forged request executed a state change on behalf of the victim account. Identify the highest-impact action for reporting.'
        },
        {
          when: 'Token was bypassed',
          next: 'confirm-csrf',
          note: 'CSRF token bypassed. The token is present but not properly validated. Confirm this is consistent across multiple endpoints.'
        },
        {
          when: 'Mitigations held up',
          next: 'next-step',
          note: 'CSRF mitigations appear effective. Verify SameSite=Strict or Lax is set and tokens are properly bound to the session before concluding.'
        }
      ]
    },
    'confirm-csrf': {
      text: 'If the result was "Cross-origin PoC succeeded": Confirm the exact victim-side state change and keep the proof limited to a safe, reversible action if possible. Otherwise: Confirm the bypass path across more than one state-changing action so the weakness is clearly systemic.',
      why: 'CSRF impact depends on whether a victim browser can actually trigger a state change without intended consent.',
      signal: 'A cross-origin PoC or token bypass reliably performs a protected action in the victim context.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document all state-changing actions tested, CSRF token behavior, SameSite cookie values, and PoC attempt outcomes.'
        }
      ]
    },
    'next-step': {
      text: 'Keep the captured request, PoC HTML, cookie behavior, and token observations together so the CSRF claim is easy to audit.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  deserialize: {
    'serialized-data-found': {
      text: 'Choose the most likely format family first so the gadget research stays grounded in the actual serialization technology. If you started with "Looks like Java serialization": You are treating the payload like java-object-stream. Confirm the format markers before spending time on gadget chains. If you started with "Looks like PHP object serialization": You are treating the payload like php-serialize. Confirm the format markers before spending time on gadget chains. If you started with "Looks like Python pickle / binary blob": You are treating the payload like python-pickle. Confirm the format markers before spending time on gadget chains.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Looks like Java serialization',
          next: 'serialized-data-found'
        },
        {
          when: 'Looks like PHP object serialization',
          next: 'serialized-data-found'
        },
        {
          when: 'Looks like Python pickle / binary blob',
          next: 'serialized-data-found'
        },
        {
          next: 'identify-format',
          note: 'Identify the serialization format: Java (rO0AB), PHP (O:4: or a:), Python pickle (\\x80\\x04), .NET (AAEAAAD). Each requires different tooling.'
        }
      ]
    },
    'identify-format': {
      text: 'Fingerprint the format and likely framework version before you select gadgets or proof payloads.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Inspect gadget chains',
          next: 'inspect-gadgets',
          note: 'Research gadget chains for the detected framework version. Use ysoserial for Java, phpggc for PHP, or pickle-tools for Python.'
        }
      ]
    },
    'inspect-gadgets': {
      text: 'Pick a chain that gives you a safe confirmation path first, such as a DNS callback, file write, or other low-impact proof.',
      why: 'Inspection stages reduce guesswork by confirming assumptions against real data.',
      signal: 'Artifacts such as headers, tokens, parameters, or source patterns support the hypothesis.',
      outcomes: [
        {
          when: 'Craft the payload',
          next: 'craft-payload',
          note: 'Generate a gadget chain payload targeting a DNS callback or file write first — avoid destructive payloads during testing.'
        }
      ]
    },
    'craft-payload': {
      text: 'Choose the strongest result from your deserialization payload tests.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Remote code execution confirmed',
          next: 'test-execution',
          note: 'RCE confirmed via deserialization. Document the gadget chain, library version, injection point, and execution evidence. This is a critical severity finding.'
        },
        {
          when: 'Object injection confirmed',
          next: 'test-execution',
          note: 'Object injection confirmed without RCE. Assess whether property manipulation enables privilege escalation or authentication bypass before concluding severity.'
        },
        {
          when: 'No gadget chain worked',
          next: 'next-step',
          note: 'No gadget chain succeeded. Verify the library versions present in the classpath and consider whether custom gadget research is warranted.'
        }
      ]
    },
    'test-execution': {
      text: 'If the result was "Remote code execution confirmed": Confirm the gadget chain and execution evidence with the smallest safe payload that still proves code execution. Otherwise: Confirm how the injected object changes behavior, even if it does not reach code execution.',
      why: 'Deserialization issues become serious when gadget execution or object injection is demonstrated safely.',
      signal: 'A crafted serialized payload consistently triggers execution, a callback, or privileged object manipulation.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document the serialization format, libraries and versions identified, gadget chains tested, and execution or injection evidence.'
        }
      ]
    },
    'next-step': {
      text: 'Document the format, library assumptions, gadget chain, and the evidence that separates RCE from plain object injection.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  'ctf-stego': {
    'artifact-found': {
      text: 'Choose the artifact type first so the extraction path starts with the right tool set. If you started with "It is primarily an image": You are focusing on a image artifact. Match the tool choice to the file type before going deeper. If you started with "It is audio or media": You are focusing on a audio artifact. Match the tool choice to the file type before going deeper. If you started with "It looks like an archive / mixed blob": You are focusing on a archive artifact. Match the tool choice to the file type before going deeper.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'It is primarily an image',
          next: 'artifact-found'
        },
        {
          when: 'It is audio or media',
          next: 'artifact-found'
        },
        {
          when: 'It looks like an archive / mixed blob',
          next: 'artifact-found'
        },
        {
          when: 'Identify the hiding technique',
          next: 'identify-stego',
          note: 'Run strings, file, and binwalk first for quick wins. Then match the file type to the appropriate stego tool: zsteg for PNG/BMP, steghide for JPEG.'
        }
      ]
    },
    'identify-stego': {
      text: 'Look for the quickest clues first: file signatures, appended data, metadata, or LSB-style patterns.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Extract metadata',
          next: 'extract-metadata',
          note: 'Run exiftool to dump all metadata fields. Check for embedded GPS, comments, software fields, and unusual tags that may carry hints.'
        }
      ]
    },
    'extract-metadata': {
      text: 'Metadata often gives you the next password, filename, coordinate, or decode hint needed for the hidden payload.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Decode hidden data',
          next: 'decode-hidden',
          note: 'Attempt extraction with all relevant tools. Try common passphrases (challenge name, author, "password") if steghide requires one.'
        }
      ]
    },
    'decode-hidden': {
      text: 'Choose the clearest forensics outcome from your extraction attempts.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Flag was recovered',
          next: 'confirm-flag',
          note: 'Flag found. Record the full solution path for writeup: file → tool → technique → flag value.'
        },
        {
          when: 'Hidden data extracted but not solved',
          next: 'confirm-flag',
          note: 'Hidden data extracted but flag not yet recovered. The extracted data may be encoded or encrypted — run it through decode or crypto flow.'
        },
        {
          when: 'Nothing useful found yet',
          next: 'next-step',
          note: 'Nothing found yet. Try alternate tools, different extraction parameters, and look for multiple layers. LSB stego may require custom scripts if standard tools miss it.'
        }
      ]
    },
    'confirm-flag': {
      text: 'If the result was "Flag was recovered": Re-run the extraction path once so the solution is stable enough for a writeup. Otherwise: Confirm the extracted data is real and decide whether it needs decode or crypto follow-up before you keep digging in the original file.',
      why: 'Forensics progress is only complete when the extraction path is clear enough to reproduce and explain.',
      signal: 'The hidden data or flag can be recovered again with the same tool chain and artifact.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Review strings output, hex dump for appended data, and try all matching stego tools before concluding the file contains no hidden data.'
        }
      ]
    },
    'next-step': {
      text: 'Capture the artifact, tool chain, extraction settings, and any passwords or hints so the solve path is easy to replay.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  'ctf-web': {
    'source-hint-found': {
      text: 'Choose the strongest lead first so the chain starts with something concrete instead of broad guessing. If you started with "Start from source / comment leak": You are following the source-leak lead. Keep the first foothold explicit so the chain is easy to explain later. If you started with "Start from template / SSTI hint": You are following the template-hint lead. Keep the first foothold explicit so the chain is easy to explain later. If you started with "Start from auth / access control issue": You are following the auth-issue lead. Keep the first foothold explicit so the chain is easy to explain later.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Start from source / comment leak',
          next: 'source-hint-found'
        },
        {
          when: 'Start from template / SSTI hint',
          next: 'source-hint-found'
        },
        {
          when: 'Start from auth / access control issue',
          next: 'source-hint-found'
        },
        {
          when: 'Chain the first vulnerability',
          next: 'chain-first-vuln',
          note: 'Use the first vulnerability to gain initial access, leaked credentials, or an elevated token. Document the exact exploit and output.'
        }
      ]
    },
    'chain-first-vuln': {
      text: 'Turn the first bug into a concrete foothold: leaked creds, source access, a token, or another pivot point.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Chain the second vulnerability',
          next: 'chain-second-vuln',
          note: 'Chain the second vulnerability using the output of the first. Common patterns: IDOR → credential leak → login, or LFI → source read → SSTI.'
        }
      ]
    },
    'chain-second-vuln': {
      text: 'Use the output from the first foothold to reach the next restricted feature, file, or execution surface.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Pivot toward the flag',
          next: 'pivot',
          note: 'Use the chained access to pivot toward the flag. Look for admin panels, /flag.txt, environment variables, or database records.'
        }
      ]
    },
    pivot: {
      text: 'Choose the strongest chain status you confirmed.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Flag was found',
          next: 'confirm-flag',
          note: 'Flag found. Write up the full chain clearly: each vulnerability, its output, and how it fed the next step.'
        },
        {
          when: 'Chain is confirmed but flag is still ahead',
          next: 'confirm-flag',
          note: 'Vulnerability chain confirmed. Pivot through the final stage to extract the flag.'
        },
        {
          when: 'Chain broke / stalled',
          next: 'next-step',
          note: 'Chain broken. Broaden discovery for alternate entry points — check .git exposure, backup files, hidden parameters, and alternate HTTP methods.'
        }
      ]
    },
    'confirm-flag': {
      text: 'If the result was "Flag was found": Write down each pivot in order so the final solve reads like a clean chain instead of a collection of guesses. Otherwise: Confirm the chain is stable enough to pivot from the current foothold to the final flag location.',
      why: 'A web challenge chain should be documented as a sequence of concrete pivots, not a lucky one-off.',
      signal: 'Each vulnerability in the chain produces the next foothold or hint in a way you can replay.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document all hints found, vulnerabilities identified, and where the chain stalled. Look for alternate entry points and expand enumeration.'
        }
      ]
    },
    'next-step': {
      text: 'Document the whole chain end to end: first clue, first vulnerability, second vulnerability, pivot, and final target.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  }
}
