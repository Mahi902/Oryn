
/**
 * Fix for Right-Click Menu: Paste, Paste Plain, and Horizontal Line
 */

// 1. Fix Horizontal Line: Call the existing insertHR function properly
const hrSubItem = document.querySelector('.wcm-sub-item[onclick*="insertHR"]');
if (hrSubItem) {
    hrSubItem.onclick = function(e) {
        e.stopPropagation();
        closeWinMenu();
        // Ensure the editor has focus before inserting
        const activePage = S.currentContextPage ? S.currentContextPage.querySelector('.page-content') : document.querySelector('#editorArea .page-content');
        if (activePage) activePage.focus();
        insertHR();
    };
}

// 2. Fix Paste & Paste as Plain Text
async function performPaste(asPlainText = false) {
    try {
        const text = await navigator.clipboard.readText();
        if (!text) return;

        // Restore the caret position that was saved when the context menu opened
        const targetPage = S.currentContextPage
            ? S.currentContextPage.querySelector('.page-content')
            : document.querySelector('#editorArea .page-content');

        targetPage.focus();

        // Restore the saved selection/caret
        if (S.savedPasteRange) {
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(S.savedPasteRange);
        }

        if (asPlainText) {
            document.execCommand('insertText', false, text);
        } else {
            const htmlPaste = text.replace(/\n/g, '<br>');
            document.execCommand('insertHTML', false, htmlPaste);
        }

        showToast(asPlainText ? 'Pasted as plain text' : 'Pasted from clipboard', 'success');
    } catch (err) {
        showToast('Clipboard access denied. Use Ctrl+V', 'error');
        console.error('Paste error:', err);
    }
}

// Map the UI buttons to the new Paste functions
document.querySelectorAll('.wcm-item, .wcm-sub-item').forEach(item => {
    const label = item.textContent.toLowerCase();
    
    if (label.includes('paste') && !label.includes('plain')) {
        item.onclick = (e) => { e.stopPropagation(); closeWinMenu(); performPaste(false); };
    } 
    else if (label.includes('paste') && label.includes('plain')) {
        item.onclick = (e) => { e.stopPropagation(); closeWinMenu(); performPaste(true); };
    }
});

