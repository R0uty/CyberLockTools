// Reference guidance for each flow stage, shown beside a note in the side pane.
// text: what the stage is about; why: why it matters; signal: what counts as a real signal.
// outcomes: where each result leads. `next` is a stage id of the same flow; `flow` is the key
// of another flow to start a note from. An outcome with neither leads to no stage.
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
  },
  login: {
    'login-page': {
      text: 'You found a login form on a web page. Start with simple checks and choose how you want to compare the behavior first.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Try common/default credentials',
          next: 'test-login'
        },
        {
          when: 'Test input behavior',
          next: 'test-login'
        }
      ]
    },
    'test-login': {
      text: 'If you started with "Try common/default credentials": Start with simple combinations like admin/admin or admin/password, then try small variations such as admin/admin123 or blank values. If you started with "Test input behavior": Try basic usernames and passwords, then make small changes and watch for differences in messages, timing, or validation behavior.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          next: 'result'
        }
      ]
    },
    result: {
      text: 'Choose what happened after testing the login form so the flow can guide the next branch.',
      why: 'Authentication result differences reveal whether controls are weak, inconsistent, or simply noisy.',
      signal: 'Consistent success or consistently different error/timing behavior across repeated controlled attempts.',
      outcomes: [
        {
          when: 'Login success',
          next: 'next-step',
          note: 'A basic or default login working is already a strong sign of weak authentication and should be validated carefully.'
        },
        {
          when: 'Error message',
          next: 'analyze-error'
        },
        {
          when: 'No change',
          next: 'next-step',
          note: 'No visible change does not mean the login is safe. Small input changes, timing differences, and hidden validation issues can still matter.'
        }
      ]
    },
    'analyze-error': {
      text: 'Look for differences such as wrong username versus wrong password responses. Even small wording or timing changes can reveal useful clues about the login logic.',
      why: 'Analysis stages turn raw observations into defensible conclusions.',
      signal: 'Clear deltas in payload, status, timing, or content that remain stable across retries.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Different login behaviors can reveal weaknesses, so the next step is to test basic injection or bypass ideas carefully.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Login success": A successful login with simple credentials is a meaningful signal. Next, confirm what access was granted and whether the same weakness appears elsewhere in the authorized test scope. If the result was "Error message": Different login errors can reveal how authentication decisions are made. Next, compare responses carefully and use that signal to choose the most relevant follow-up flow. Otherwise: Even without visible changes, the login flow may still reveal useful patterns. Keep comparing behavior carefully and move into a more specific follow-up flow if new signals appear.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Input Testing',
          flow: 'input'
        },
        {
          when: 'Continue to Request Tampering',
          flow: 'request'
        },
        {
          when: 'Continue to Authorization Testing',
          flow: 'authz'
        },
        {
          when: 'Continue to Session Testing',
          flow: 'session'
        }
      ]
    }
  },
  discovery: {
    'web-page-found': {
      text: 'You discovered a website or endpoint, but nothing obvious is visible. Start by confirming what is exposed, then move into hidden content discovery within the authorized scope.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Look for hidden content',
          next: 'discovery'
        }
      ]
    },
    discovery: {
      text: 'Check common paths, hidden files, backup names, and likely directories. Tools such as ffuf or dirb can help you compare likely routes and filenames more efficiently.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'enumerate'
        }
      ]
    },
    enumerate: {
      text: 'Use directory or file discovery results to compare status codes, redirects, headers, and response differences for interesting hits.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'result'
        }
      ]
    },
    result: {
      text: 'Select the outcome that best matches what happened during discovery so the flow can guide the next move.',
      why: 'Result selection drives the next branch, so this is where many false positives can be avoided.',
      signal: 'Observed outcomes can be reproduced at least twice under the same conditions.',
      outcomes: [
        {
          when: 'Found new endpoint',
          next: 'investigate'
        },
        {
          when: 'Found a restricted page',
          next: 'next-step',
          note: 'A 403 can still be useful. It proves something exists there, so note it and keep exploring related paths or access patterns.'
        },
        {
          when: 'Nothing found',
          next: 'next-step',
          note: 'Nothing found yet usually means the obvious guesses were not enough. Broaden the wordlist, vary extensions, and keep exploring adjacent paths.'
        }
      ]
    },
    investigate: {
      text: 'Open the new endpoint, inspect the content, and look for clues such as parameters, downloadable files, references to hidden areas, or other reusable signals.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Keep exploring what you found and switch to other flows when the new content suggests login testing, decoding, or deeper inspection.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Found new endpoint": Keep exploring the content you discovered, then move into other flows if the new page suggests login testing, decoding, or deeper analysis. If the result was "Found a restricted page": A restricted response still reveals useful structure. Keep comparing nearby paths and move into other flows if the endpoint suggests authentication or access control checks. Otherwise: If nothing useful appeared yet, broaden the discovery approach and keep exploring nearby paths. Move into other flows when new clues appear.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Login Testing',
          flow: 'login'
        },
        {
          when: 'Continue to API Testing',
          flow: 'api'
        },
        {
          when: 'Continue to Authorization Testing',
          flow: 'authz'
        },
        {
          when: 'Continue to Request Tampering',
          flow: 'request'
        }
      ]
    }
  },
  enumeration: {
    'service-found': {
      text: 'You found an exposed service or host worth exploring. Choose the service family first so the flow can point you toward the most useful enumeration path.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'SMB or Windows service',
          next: 'identify-service'
        },
        {
          when: 'LDAP or directory service',
          next: 'identify-service'
        },
        {
          when: 'SNMP or generic network service',
          next: 'identify-service'
        }
      ]
    },
    'identify-service': {
      text: 'If you started with "SMB or Windows service": Confirm SMB versions, shares, and account exposure with service-aware checks such as Nmap scripts, enum4linux-ng, or smbclient. If you started with "LDAP or directory service": Confirm bind options, naming context, and exposed users or groups with ldapsearch and basic service fingerprinting. If you started with "SNMP or generic network service": Confirm ports, banners, and protocol details with Nmap and other service-aware checks when they fit the target.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'enumerate-service'
        }
      ]
    },
    'enumerate-service': {
      text: 'Gather concrete data now: usernames, shares, naming contexts, community strings, version details, or readable files that can inform the next step.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'result'
        }
      ]
    },
    result: {
      text: 'Select the strongest thing you uncovered during enumeration so the flow can steer the follow-up.',
      why: 'Result selection drives the next branch, so this is where many false positives can be avoided.',
      signal: 'Observed outcomes can be reproduced at least twice under the same conditions.',
      outcomes: [
        {
          when: 'Found usernames or groups',
          next: 'inspect-findings'
        },
        {
          when: 'Found accessible share or files',
          next: 'inspect-findings'
        },
        {
          when: 'Found config or version detail',
          next: 'inspect-findings'
        },
        {
          when: 'Nothing useful yet',
          next: 'next-step',
          note: 'Even when enumeration looks quiet, record the service details and try a different protocol-specific tool or script set before moving on.'
        }
      ]
    },
    'inspect-findings': {
      text: 'Validate what you found and decide how it can be reused. Usernames can inform login testing, shares can expose useful data, and config details can help identify the right follow-up path.',
      why: 'Inspection stages reduce guesswork by confirming assumptions against real data.',
      signal: 'Artifacts such as headers, tokens, parameters, or source patterns support the hypothesis.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Use the strongest finding as your next entry point: valid usernames, readable shares, config files, and protocol details often unlock the next flow.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Nothing useful yet": Try another enumeration angle, widen the checks, or pivot back into recon until a stronger lead stands out. Otherwise: Take the strongest artifact you found and move into the matching follow-up flow, such as login testing, authorization checks, or deeper analysis.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Login Testing',
          flow: 'login'
        },
        {
          when: 'Continue to Authorization Testing',
          flow: 'authz'
        }
      ]
    }
  },
  input: {
    'input-field-found': {
      text: 'You found a search box, form, or URL parameter that accepts user input. Start by checking how the application handles simple input changes.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test how input is handled',
          next: 'test-input'
        }
      ]
    },
    'test-input': {
      text: 'Enter simple values like normal text, special characters, or quotes such as \' or " and watch how the page reacts.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          next: 'response-change'
        }
      ]
    },
    'response-change': {
      text: 'Select the outcome that best matches what happened after you tested the input field.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Page changed',
          next: 'analyze-behavior'
        },
        {
          when: 'Error shown',
          next: 'analyze-behavior'
        },
        {
          when: 'No difference',
          next: 'next-step',
          note: 'No visible difference can still mean filtering or normalization is happening behind the scenes, so keep comparing how different inputs are handled.'
        }
      ]
    },
    'analyze-behavior': {
      text: 'A visible page change or error can indicate weak input handling. Compare responses carefully and consider trying structured or encoded variations to better understand how the field is processed.',
      why: 'Analysis stages turn raw observations into defensible conclusions.',
      signal: 'Clear deltas in payload, status, timing, or content that remain stable across retries.',
      outcomes: [
        {
          next: 'next-step',
          note: 'The next step is to test for common input handling weaknesses, such as injection or filtering issues, or switch into a more specific flow based on what changed.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "No difference": Even when nothing obvious changes, keep comparing how the application handles different inputs and move into a more specific flow if stronger signals appear. Otherwise: Use what you observed to guide the next step, especially if the response suggests validation issues, filtering differences, or unsafe input handling.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Request Tampering',
          flow: 'request'
        },
        {
          when: 'Continue to Response Analysis',
          flow: 'response'
        }
      ]
    }
  },
  api: {
    'api-endpoint-found': {
      text: 'You discovered an API endpoint. Choose the first check to understand how the endpoint defines expected inputs and access rules.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Check OpenAPI or docs',
          next: 'inspect-spec'
        },
        {
          when: 'Baseline live request traffic',
          next: 'inspect-spec'
        }
      ]
    },
    'inspect-spec': {
      text: 'If you started with "Check OpenAPI or docs": Review schema fields, required auth headers, and response models. Look for endpoints that expose debug, admin, or internal behavior. If you started with "Baseline live request traffic": Capture a valid request and response pair first so you can compare auth and payload changes without extra noise.',
      why: 'Inspection stages reduce guesswork by confirming assumptions against real data.',
      signal: 'Artifacts such as headers, tokens, parameters, or source patterns support the hypothesis.',
      outcomes: [
        {
          next: 'test-auth'
        }
      ]
    },
    'test-auth': {
      text: 'Compare missing tokens, expired tokens, role changes, and method changes. Keep one variable per request so you can attribute behavior clearly.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          next: 'response-review'
        }
      ]
    },
    'response-review': {
      text: 'Choose the strongest signal from your authentication and request-variation checks.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Auth bypass signals',
          next: 'classify-risk'
        },
        {
          when: 'Schema or debug leak',
          next: 'classify-risk'
        },
        {
          when: 'Stable response only',
          next: 'next-step',
          note: 'If the endpoint looks stable, keep testing method changes, missing-token behavior, and object-level access checks before closing the path.'
        }
      ]
    },
    'classify-risk': {
      text: 'Map the behavior to likely issue classes such as broken auth, broken object-level authorization, excessive data exposure, or unsafe debug output.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Carry the strongest API finding into vulnerability validation and document exact request and response pairs for reproducibility.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Stable response only": If behavior looked stable, expand coverage to related endpoints, methods, and object IDs before treating the path as lower risk. Otherwise: Preserve the request and response evidence, then move into the most relevant follow-up flow for validation and impact assessment.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Authorization Testing',
          flow: 'authz'
        },
        {
          when: 'Continue to Exploitation',
          flow: 'exploitation'
        }
      ]
    }
  },
  response: {
    'response-data-found': {
      text: 'You received a response from a server, API, request, or page that contains structured or unusual data. Start by inspecting the response closely.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Inspect the response',
          next: 'analyze-data'
        }
      ]
    },
    'analyze-data': {
      text: 'Look for patterns such as JSON structures, tokens, encoded values, IDs, hidden fields, or anything that seems reusable in later requests.',
      why: 'Analysis stages turn raw observations into defensible conclusions.',
      signal: 'Clear deltas in payload, status, timing, or content that remain stable across retries.',
      outcomes: [
        {
          next: 'interesting-data'
        }
      ]
    },
    'interesting-data': {
      text: 'Select the outcome that best matches what you found in the response.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Found token',
          next: 'investigate-value'
        },
        {
          when: 'Found encoded value',
          next: 'investigate-value'
        },
        {
          when: 'Nothing useful',
          next: 'next-step',
          note: 'If nothing stands out yet, keep comparing fields, formatting the response, and checking whether hidden values appear in related requests.'
        }
      ]
    },
    'investigate-value': {
      text: 'Try decoding, formatting, or identifying the value type. Check whether it looks like a JWT, Base64 blob, JSON object, token, or another reusable value with a clear purpose.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Use the data you found in follow-up requests, validation points, or another flow that matches the value type you discovered.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Nothing useful": Keep reviewing related responses and compare values across requests. If more structure appears later, move into a more specific flow. Otherwise: Use the data you discovered in further requests, validation points, or another flow depending on whether it behaves like a token, encoded value, or structured object.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Authorization Testing',
          flow: 'authz'
        },
        {
          when: 'Continue to Session Testing',
          flow: 'session'
        },
        {
          when: 'Continue to Decode Flow',
          flow: 'decode'
        }
      ]
    }
  },
  request: {
    'http-request-observed': {
      text: 'You captured or noticed a request being sent to the server. Start by choosing whether you want to modify the request and see how the application reacts.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Modify the request',
          next: 'tamper-request'
        }
      ]
    },
    'tamper-request': {
      text: 'Change one part of the request at a time. Compare adjustments to parameters, headers, IDs, or values such as id=1 to id=2, and watch how the server responds.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'response-changed'
        }
      ]
    },
    'response-changed': {
      text: 'Select the outcome that best matches what happened after you modified the request.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Different data returned',
          next: 'analyze-impact'
        },
        {
          when: 'Error message',
          next: 'analyze-impact'
        },
        {
          when: 'No change',
          next: 'next-step',
          note: 'No visible change can still be useful. Keep adjusting one part of the request at a time and compare IDs, headers, methods, or removed fields carefully.'
        }
      ]
    },
    'analyze-impact': {
      text: 'A changed response or error can indicate weak validation, missing access control, or trust in client-controlled values. Keep comparing careful variations to understand what the server is actually checking.',
      why: 'Analysis stages turn raw observations into defensible conclusions.',
      signal: 'Clear deltas in payload, status, timing, or content that remain stable across retries.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Keep manipulating the request and combine this with input testing or enumeration flows when the behavior suggests deeper validation or access control issues.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "No change": Keep comparing one change at a time. If later responses begin to differ, move into a more specific follow-up flow. Otherwise: Use the response differences you observed to guide the next step, especially where access control, validation, or data exposure may be involved.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Authorization Testing',
          flow: 'authz'
        },
        {
          when: 'Continue to Exploitation',
          flow: 'exploitation'
        }
      ]
    }
  },
  authz: {
    'privileged-action-found': {
      text: 'You found an action that should be restricted. Start by choosing which privilege boundary you want to validate first.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test role boundary',
          next: 'baseline-request'
        },
        {
          when: 'Test ownership boundary',
          next: 'baseline-request'
        }
      ]
    },
    'baseline-request': {
      text: 'If you started with "Test role boundary": Capture one allowed request from a privileged account and one denied request from a lower-privileged account if possible. If you started with "Test ownership boundary": Capture a valid request for your own object first, then compare the same request against another object ID.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'role-switch-test'
        }
      ]
    },
    'role-switch-test': {
      text: 'Compare the baseline request against lower-privileged tokens, different object IDs, or reduced role context while keeping the request structure consistent.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          next: 'access-result'
        }
      ]
    },
    'access-result': {
      text: 'Select what happened after role or ownership changes.',
      why: 'Result selection drives the next branch, so this is where many false positives can be avoided.',
      signal: 'Observed outcomes can be reproduced at least twice under the same conditions.',
      outcomes: [
        {
          when: 'Unauthorized access granted',
          next: 'confirm-impact'
        },
        {
          when: 'Partial bypass behavior',
          next: 'confirm-impact'
        },
        {
          when: 'Blocked correctly',
          next: 'next-step',
          note: 'No bypass yet. Keep varying resource ownership, role claims, and direct object references while changing one factor at a time.'
        }
      ]
    },
    'confirm-impact': {
      text: 'Verify exactly what unauthorized read or write scope is exposed, then capture minimal evidence that shows impact without broad data access.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Document the exact privilege context, request delta, and impact scope so remediation can enforce server-side authorization checks.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Blocked correctly": Authorization controls look correct for this path, but keep sampling nearby endpoints and object types before closing it out. Otherwise: Document the privilege context, request difference, and affected scope, then move into remediation-focused follow-up and controlled impact validation.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Exploitation',
          flow: 'exploitation'
        }
      ]
    }
  },
  exploitation: {
    'confirmed-finding': {
      text: 'You already have a validated issue in an authorized target. Start by deciding how to demonstrate impact with the least disruptive action that still makes the finding clear.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Use a read-only proof',
          next: 'prepare-validation'
        },
        {
          when: 'Use a tightly bounded change',
          next: 'prepare-validation'
        }
      ]
    },
    'prepare-validation': {
      text: 'If you started with "Use a read-only proof": Use the smallest request or interaction that demonstrates the issue without changing data when possible, and define exactly what success should look like. If you started with "Use a tightly bounded change": Define the smallest allowed state change, how you will verify it, and how you will restore the target immediately after the proof.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'execute-safely'
        }
      ]
    },
    'execute-safely': {
      text: 'Carry out the approved validation step once, observe the exact response, and avoid repeated or broader actions beyond the agreed test plan.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'impact-observed'
        }
      ]
    },
    'impact-observed': {
      text: 'Choose the outcome that best matches the controlled validation so the flow can guide the right wrap-up.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Clear impact confirmed',
          next: 'document-impact'
        },
        {
          when: 'Partial impact only',
          next: 'document-impact'
        },
        {
          when: 'No safe proof yet',
          next: 'next-step',
          note: 'Pause and tighten the validation plan before retrying. A clean proof matters more than forcing the result.'
        }
      ]
    },
    'document-impact': {
      text: 'Capture the exact request, response, observed effect, scope, and cleanup details. A good record should let another reviewer understand the issue without recreating broad impact.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Preserve the exact proof, record scope, and hand off clear remediation details so the issue can be fixed without repeating unnecessary impact.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "No safe proof yet": Refine the validation plan, tighten the scope, and return only when you can demonstrate the issue clearly and safely. Otherwise: Package the evidence, scope, impact, and remediation notes so the finding can move cleanly into review and fixing.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: []
    }
  },
  'info-disclosure': {
    'source-found': {
      text: 'You found client-side code, an error page, or a response that might leak internal details. Choose where to start looking.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Review page source and JS files',
          next: 'inspect-source'
        },
        {
          when: 'Trigger and inspect error responses',
          next: 'inspect-source'
        },
        {
          when: 'Probe for exposed config files',
          next: 'inspect-source'
        }
      ]
    },
    'inspect-source': {
      text: 'If you started with "Review page source and JS files": Look for HTML comments, hardcoded API keys, internal URLs, developer notes, and JS files that reveal endpoint paths or tokens. If you started with "Trigger and inspect error responses": Trigger error conditions with malformed input, invalid paths, or missing parameters. Watch for stack traces, framework versions, file paths, and database details. If you started with "Probe for exposed config files": Check for exposed config and support files such as .git/HEAD, .env, .DS_Store, backups (.bak, .old, ~), and common debug endpoints.',
      why: 'Inspection stages reduce guesswork by confirming assumptions against real data.',
      signal: 'Artifacts such as headers, tokens, parameters, or source patterns support the hypothesis.',
      outcomes: [
        {
          next: 'sensitive-data'
        }
      ]
    },
    'sensitive-data': {
      text: 'Select what you found so the flow can guide the right next move.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Found credentials or keys',
          next: 'assess-exposure'
        },
        {
          when: 'Found source code or internal paths',
          next: 'assess-exposure'
        },
        {
          when: 'Nothing sensitive',
          next: 'next-step',
          note: 'No clear leak yet. Broaden the search to backup files, error-triggering inputs, and alternate response formats before closing this path.'
        }
      ]
    },
    'assess-exposure': {
      text: 'Evaluate the scope: can leaked credentials be reused elsewhere? Do internal paths reveal hidden endpoints? Document exactly what is exposed and how it expands the attack surface.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Use leaked details to feed other flows: credentials go to login testing, internal paths to discovery, and exposed logic to input or API testing.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Found credentials or keys": Leaked credentials or keys should be assessed carefully. Use the Login flow for credential pairs or the API Testing flow for API keys and tokens. If the result was "Found source code or internal paths": Internal paths and source code can reveal hidden endpoints, logic clues, and parameter names. Feed those signals into Discovery or Input Testing flows. Otherwise: No clear leak appeared yet. Broaden the search to alternate error conditions, backup files, and other response formats before closing.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Login Testing',
          flow: 'login'
        },
        {
          when: 'Continue to API Testing',
          flow: 'api'
        },
        {
          when: 'Continue to Discovery',
          flow: 'discovery'
        },
        {
          when: 'Continue to Input Testing',
          flow: 'input'
        }
      ]
    }
  },
  session: {
    'session-captured': {
      text: 'You have an active session token or cookie. Choose what to check first.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Check cookie flags and scope',
          next: 'inspect-session'
        },
        {
          when: 'Test session lifecycle',
          next: 'inspect-session'
        },
        {
          when: 'Check CSRF protection',
          next: 'inspect-session'
        }
      ]
    },
    'inspect-session': {
      text: 'If you started with "Check cookie flags and scope": Check Secure, HttpOnly, and SameSite attributes, along with cookie domain, path scope, and whether the session ID appears strong enough. If you started with "Test session lifecycle": Check whether session IDs rotate after login, whether old tokens remain valid after logout, and how expired sessions are handled. If you started with "Check CSRF protection": Identify state-changing endpoints and check whether anti-CSRF protections are enforced. Compare behavior when the token is missing or changed.',
      why: 'Inspection stages reduce guesswork by confirming assumptions against real data.',
      signal: 'Artifacts such as headers, tokens, parameters, or source patterns support the hypothesis.',
      outcomes: [
        {
          next: 'test-session'
        }
      ]
    },
    'test-session': {
      text: 'Run the check and compare before and after behavior. Change one variable at a time, such as swapping tokens between users, replaying expired tokens, or removing CSRF fields.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          when: 'Session fixation possible',
          next: 'next-step'
        },
        {
          when: 'Missing security flags',
          next: 'next-step'
        },
        {
          when: 'CSRF protection missing',
          next: 'next-step',
          note: 'Missing CSRF protection on state-changing actions is a real finding. Document the exact endpoint and method before moving to exploitation.'
        },
        {
          when: 'Session looks secure',
          next: 'next-step',
          note: 'Session controls look solid for this endpoint. Keep sampling other actions and check whether token rotation happens after privilege changes.'
        }
      ]
    },
    'session-result': {
      text: 'If the result was "Session fixation possible": Session fixation means a known session ID may be usable before login. This is a meaningful finding if the token is not rotated during authentication. If the result was "Missing security flags": Missing Secure, HttpOnly, or SameSite flags increase the risk of session theft or misuse. If the result was "CSRF protection missing": State-changing actions without CSRF protection may be vulnerable to cross-site request submission. Otherwise: Session handling looks correct for this endpoint. Keep checking other actions and edge cases.',
      why: 'Result selection drives the next branch, so this is where many false positives can be avoided.',
      signal: 'Observed outcomes can be reproduced at least twice under the same conditions.',
      outcomes: [
        {
          next: 'next-step',
          note: 'Carry session findings into authorization testing or exploitation depending on severity.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "Session looks secure": Session controls look solid here. Keep sampling other endpoints and check whether token behavior changes across privilege levels. Otherwise: Document the session weakness and consider moving into Authorization Testing to see whether it compounds with privilege boundary issues.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Authorization Testing',
          flow: 'authz'
        },
        {
          when: 'Continue to Exploitation',
          flow: 'exploitation'
        }
      ]
    }
  },
  upload: {
    'upload-found': {
      text: 'You found a file upload endpoint. Choose the first angle based on what the upload appears to accept.',
      why: 'This step helps tighten your hypothesis before committing to a branch or claim.',
      signal: 'At least one reproducible indicator supports your conclusion, and contradictory signals are noted.',
      outcomes: [
        {
          when: 'Test extension filtering',
          next: 'test-upload'
        },
        {
          when: 'Test MIME type handling',
          next: 'test-upload'
        },
        {
          when: 'Test content-based validation',
          next: 'test-upload'
        }
      ]
    },
    'test-upload': {
      text: 'If you started with "Test extension filtering": Compare how the upload handles double extensions, null-byte variants, case changes, and uncommon executable extensions. If you started with "Test MIME type handling": Compare how the server handles differences between the file extension and the declared Content-Type header. If you started with "Test content-based validation": Compare how the upload handles valid file headers, mixed-content files, or files whose content does not fully match their apparent type.',
      why: 'Testing stages establish controlled comparisons that separate expected behavior from flaws.',
      signal: 'Input or request variations produce specific, repeatable behavior differences.',
      outcomes: [
        {
          next: 'upload-result'
        }
      ]
    },
    'upload-result': {
      text: 'Select what happened after your upload attempt.',
      why: 'Upload outcomes distinguish harmless filter behavior from exploitable server-side handling gaps.',
      signal: 'File acceptance, storage, execution, or direct retrieval behaviors that are consistent across controlled variants.',
      outcomes: [
        {
          when: 'File was executed server-side',
          next: 'analyze-upload'
        },
        {
          when: 'Filter bypassed but not executed',
          next: 'analyze-upload'
        },
        {
          when: 'Upload was blocked',
          next: 'next-step',
          note: 'Upload was blocked or sanitized. Try alternate extensions, double extensions, null bytes, or different Content-Type values before closing.'
        }
      ]
    },
    'analyze-upload': {
      text: 'Determine the full scope: where the file is stored, whether it can be accessed directly, whether the server parses or renders it, and what content types are served back to the browser.',
      why: 'Analysis stages turn raw observations into defensible conclusions.',
      signal: 'Clear deltas in payload, status, timing, or content that remain stable across retries.',
      outcomes: [
        {
          next: 'next-step',
          note: 'If the upload bypass succeeded, move into controlled exploitation to prove impact safely and document the chain.'
        }
      ]
    },
    'next-step': {
      text: 'If the result was "File was executed server-side": Server-side execution through upload is a serious finding. Move into controlled validation so you can demonstrate impact safely and document the full chain. If the result was "Filter bypassed but not executed": A bypassed filter is still a meaningful finding even without execution. Document the bypass method and assess whether the stored file creates additional risk. Otherwise: If the upload was blocked, compare alternate file types, validation paths, and request context to see whether the filtering changes under different conditions.',
      why: 'A deliberate next step keeps the investigation focused on validation instead of random exploration.',
      signal: 'The chosen follow-up is directly justified by prior observed behavior and recorded evidence.',
      outcomes: [
        {
          when: 'Continue to Exploitation',
          flow: 'exploitation'
        },
        {
          when: 'Continue to Request Tampering',
          flow: 'request'
        }
      ]
    }
  }
}
