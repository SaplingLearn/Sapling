"""Email: the Resend sender and what it sends.

* ``service``: ``send_email``, the only Resend caller (dedupe, suppressions,
  hashed recipients).
* ``templates``: the HTML and text bodies.
* ``variables``: the variables a template may use.
* ``shape``: length and shape rules for broadcast copy.

Named ``mail`` rather than ``email`` so it never reads like the stdlib
package. Import the module you need; this package re-exports nothing.
"""
