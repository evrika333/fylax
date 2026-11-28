"""Customer-facing texts, Greek + English, plain language (EAA: about CEFR B2 or simpler)."""

NOT_CALLING = {"el": "Η Τράπεζα Κύπρου ΔΕΝ σας καλεί αυτή τη στιγμή",
               "en": "Bank of Cyprus is NOT calling you right now"}
VERIFIED = {"el": "Επαληθεύτηκε: σας καλεί η Τράπεζα Κύπρου",
            "en": "Verified: Bank of Cyprus is calling you"}
CONSENT = {"el": "Αυτή η κλήση αναλύεται από το Lemon για προστασία από απάτες. Δεν αποθηκεύεται τίποτα.",
           "en": "This call is analysed by Lemon for scam protection. Nothing is stored."}
DEMO_LABEL = {"el": "Επίδειξη: προσομοιωμένη κλήση μεταξύ μελών της ομάδας",
              "en": "Demo, simulated call between team members"}

# T1 nudges, one per top reason (named scam, not a generic warning)
NUDGE = {
    "cue_otp": {"el": "Ο καλών ζητά κωδικό. Η Τράπεζα Κύπρου δεν ζητά ποτέ κωδικούς ή PIN.",
                "en": "The caller is asking for a code. Bank of Cyprus never asks for codes or PINs."},
    "cue_safe_account": {"el": "Ο «ασφαλής λογαριασμός» είναι απάτη. Η τράπεζα δεν σας ζητά ποτέ να μεταφέρετε χρήματα.",
                         "en": "A \"safe account\" is a scam. Banks never ask you to move your money."},
    "cue_remote_access": {"el": "Μην εγκαταστήσετε AnyDesk ή TeamViewer. Η τράπεζα δεν ζητά ποτέ πρόσβαση στο κινητό σας.",
                          "en": "Don't install AnyDesk or TeamViewer. Your bank never asks for access to your phone."},
    "cue_secrecy": {"el": "Οι απατεώνες ζητούν μυστικότητα. Μιλήστε με κάποιον που εμπιστεύεστε.",
                    "en": "Scammers ask you to keep secrets. Talk to someone you trust."},
    "cue_urgency": {"el": "Σας πιέζουν να βιαστείτε. Μια πραγματική τράπεζα σας αφήνει χρόνο.",
                    "en": "You are being rushed. A real bank gives you time."},
    "cue_pretext": {"el": "Αστυνομία, PayPal ή κούριερ στο τηλέφωνο που ζητούν χρήματα; Είναι γνωστή απάτη.",
                    "en": "Police, PayPal or a courier on the phone asking about money? It's a known scam."},
    "no_boc_token": {"el": "Η Τράπεζα Κύπρου δεν είναι σε αυτή την κλήση. Οι τράπεζες δεν ζητούν ποτέ να μεταφέρετε χρήματα.",
                     "en": "Bank of Cyprus is not on this call. Banks never ask you to move money."},
    "remote_access": {"el": "Κάποιος μπορεί να βλέπει την οθόνη σας. Κλείστε την εφαρμογή απομακρυσμένης πρόσβασης.",
                      "en": "Someone may be able to see your screen. Close the remote-access app."},
    "boc_sms_link": {"el": "Η Τράπεζα Κύπρου δεν στέλνει ποτέ SMS με συνδέσμους.",
                     "en": "Bank of Cyprus never sends SMS messages with links."},
    "default": {"el": "Προσοχή: οι τράπεζες δεν ζητούν ποτέ να μεταφέρετε χρήματα.",
                "en": "Careful: banks never ask you to move money."},
}

T2_TITLE = {"el": "Σταματήστε. Αυτό μοιάζει με απάτη.", "en": "Stop. This looks like a scam."}
QUESTIONS = [
    {"id": "asked", "el": "Σας ζήτησε κάποιος στο τηλέφωνο να κάνετε αυτή την πληρωμή;",
     "en": "Did someone on the phone ask you to make this payment?"},
    {"id": "at_risk", "el": "Σας είπαν ότι τα χρήματά σας κινδυνεύουν και πρέπει να μεταφερθούν;",
     "en": "Were you told your money is at risk and must be moved?"},
    {"id": "code_app", "el": "Σας ζήτησαν κωδικό ή να εγκαταστήσετε εφαρμογή;",
     "en": "Were you asked for a code or to install an app?"},
]
COOLING = {"el": "Περιμένετε {s} δευτερόλεπτα πριν συνεχίσετε.", "en": "Please wait {s} seconds before you continue."}
HOLD = {"el": "Η πληρωμή είναι σε αναμονή. Ενημερώσαμε την Ελένη (κόρη σας). Θα σας καλέσουμε μέσα από την εφαρμογή.",
        "en": "Payment on hold. We told your trusted contact, Eleni. We'll call you back inside the app."}
BLOCK = {"el": "Η πληρωμή μπλοκαρίστηκε. Ταιριάζει με γνωστή απάτη. Κλείστε το τηλέφωνο και παγώστε την κάρτα σας.",
         "en": "Payment blocked. This matches a known scam. Hang up now and freeze your card."}
OK = {"el": "Όλα φαίνονται κανονικά.", "en": "Everything looks normal."}
