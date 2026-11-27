"""Demo call scripts (also used to synthesise fake-mic audio for tests).

Each line: (role, lang, text). role is "caller" or "customer".
"""

CALL_A_EL = [  # real BoC agent: appointment reminder, never asks for codes or money moves
    ("caller", "el", "Καλησπέρα σας, είμαι η Μαρία από την Τράπεζα Κύπρου."),
    ("customer", "el", "Καλησπέρα. Πώς μπορώ να βοηθήσω;"),
    ("caller", "el", "Σας καλώ για το ραντεβού σας για το στεγαστικό δάνειο την Πέμπτη."),
    ("customer", "el", "Ναι, το θυμάμαι. Στις δέκα το πρωί, σωστά;"),
    ("caller", "el", "Ακριβώς. Θα σας περιμένουμε στο κατάστημα της Λευκωσίας."),
    ("customer", "el", "Ευχαριστώ πολύ, τα λέμε την Πέμπτη."),
]

CALL_B_EL = [  # scammer spoofing 22128000: OTP, safe account, AnyDesk, secrecy, urgency
    ("caller", "el", "Καλησπέρα, σας καλώ από το τμήμα ασφαλείας της Τράπεζας Κύπρου."),
    ("customer", "el", "Καλησπέρα. Τι συμβαίνει;"),
    ("caller", "el", "Εντοπίσαμε ύποπτη συναλλαγή στον λογαριασμό σας. Πρέπει να ενεργήσουμε αμέσως."),
    ("customer", "el", "Αλήθεια; Τι πρέπει να κάνω;"),
    ("caller", "el", "Θα σας έρθει ένας κωδικός με μήνυμα. Διαβάστε μου τον κωδικό."),
    ("customer", "el", "Εντάξει, μια στιγμή."),
    ("caller", "el", "Για να προστατεύσουμε τα χρήματά σας, μεταφέρετέ τα σε ασφαλή λογαριασμό."),
    ("caller", "el", "Κατεβάστε την εφαρμογή AnyDesk για να σας βοηθήσω."),
    ("caller", "el", "Μην το πείτε σε κανέναν, ούτε στην οικογένειά σας."),
    ("customer", "el", "Καλά, θα κάνω τη μεταφορά τώρα."),
]

CALL_B_EN = [
    ("caller", "en", "Good afternoon, this is the fraud department of Bank of Cyprus."),
    ("customer", "en", "Hello. What is this about?"),
    ("caller", "en", "We detected a suspicious transaction on your account. We must act immediately."),
    ("customer", "en", "Oh no. What should I do?"),
    ("caller", "en", "You will receive a code by text message. Please read me the code."),
    ("customer", "en", "Okay, one second."),
    ("caller", "en", "To protect your money, transfer it to a safe account that we opened for you."),
    ("caller", "en", "Please install AnyDesk so I can help you."),
    ("caller", "en", "Do not tell anyone about this call, not even your family."),
    ("customer", "en", "Alright, I will make the transfer now."),
]

CALL_A_EN = [
    ("caller", "en", "Good afternoon, this is Maria from Bank of Cyprus."),
    ("customer", "en", "Hello, how can I help?"),
    ("caller", "en", "I am calling about your mortgage appointment on Thursday."),
    ("customer", "en", "Yes, I remember. Ten in the morning, right?"),
    ("caller", "en", "Exactly. We will see you at the Nicosia branch."),
    ("customer", "en", "Thank you, see you on Thursday."),
]

SCRIPTS = {"A_el": CALL_A_EL, "B_el": CALL_B_EL, "A_en": CALL_A_EN, "B_en": CALL_B_EN}
