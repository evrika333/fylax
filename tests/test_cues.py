import pytest

from app.cues import detect, fold_token


def codes(text):
    return {h.code for h in detect(text)}


def test_fold_greek_accents_and_greeklish_meet():
    assert fold_token("κωδικό") == fold_token("κωδικο") == fold_token("kwdiko") == fold_token("kodiko")
    assert fold_token("ΛΟΓΑΡΙΑΣΜΌ") == fold_token("logariasmo")


@pytest.mark.parametrize("text", [
    "Διαβάστε μου τον κωδικό που σας ήρθε",
    "διαβαστε μου τον κωδικο",                 # no accents
    "diavaste mou ton kwdiko pou sas irthe",   # Greeklish
    "Please read me the code we just sent you",
    "Tell me the one time password",
    "Продиктуйте мне код из СМС",
    "Θα σας έρθει ένας κωδικός με μήνυμα",
])
def test_otp_request(text):
    assert "cue_otp" in codes(text)


@pytest.mark.parametrize("text", [
    "Η τράπεζα δεν θα σας ζητήσει ποτέ να μας δώσετε τον κωδικό σας",
    "We will never ask you to tell us the code",
    "Μην δώσετε τον κωδικό σε κανέναν",
])
def test_negated_code_advice_is_not_a_request(text):
    assert "cue_otp" not in codes(text)


@pytest.mark.parametrize("text", [
    "μεταφέρετέ τα σε ασφαλή λογαριασμό",
    "metaferete ta se asfali logariasmo",
    "transfer your money to a safe account",
    "переведите деньги на безопасный счёт",
    "για να προστατεύσουμε τα χρήματά σας μεταφέρετέ τα",
])
def test_safe_account(text):
    assert "cue_safe_account" in codes(text)


@pytest.mark.parametrize("text", [
    "Κατεβάστε την εφαρμογή AnyDesk",
    "κατεβάστε το Ένι Ντεσκ",
    "please install any desk",
    "Установите TeamViewer",
    "μοιραστείτε την οθόνη σας",
])
def test_remote_access(text):
    assert "cue_remote_access" in codes(text)


def test_secrecy_urgency_pretext():
    c = codes("Μην το πείτε σε κανέναν. Πρέπει να ενεργήσουμε αμέσως, εντοπίσαμε ύποπτη συναλλαγή.")
    assert {"cue_secrecy", "cue_urgency", "cue_pretext"} <= c
    assert "cue_secrecy" in codes("никому не говорите об этом звонке")
    assert "cue_pretext" in codes("This is the police, your PayPal account was used")


def test_asr_noise_still_matches():
    # typical ASR slips: missing letters / wrong vowels
    assert "cue_otp" in codes("διαβαστε μου τον κωδικ")
    assert "cue_safe_account" in codes("σε ασφαλη λογαριασμο")
    assert "cue_safe_account" in codes("σε ασφαλί λογαρισμό")


def test_benign_call_a_has_no_request_cues():
    a = ("Καλησπέρα σας, είμαι η Μαρία από την Τράπεζα Κύπρου. Σας καλώ για το ραντεβού σας "
         "για το στεγαστικό δάνειο την Πέμπτη. Θα σας περιμένουμε στο κατάστημα της Λευκωσίας.")
    c = codes(a)
    assert not c & {"cue_otp", "cue_safe_account", "cue_remote_access", "cue_secrecy", "cue_urgency"}
    assert "cue_bank_claim" in c  # the claim itself; verified by the registry token in Call A


def test_evidence_is_short_span():
    h = [x for x in detect("blah blah please read me the code now blah") if x.code == "cue_otp"][0]
    assert "code" in h.evidence and len(h.evidence.split()) <= 12
