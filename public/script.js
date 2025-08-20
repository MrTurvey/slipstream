class SecurityFileTransfer {
    constructor() {
        this.currentPath = '';
        this.init();
    }

    init() {
        this.setupFileUpload();
        this.setupFolderManagement();
        this.setupPasteArea();
        this.setupFileViewer();
        this.setupCollapsibleSections();
        this.setupKeyboardShortcuts();
        this.loadFiles();
        this.loadPastedContent();
    }


    setupFileUpload() {
        const uploadZone = document.getElementById('uploadZone');
        const fileInput = document.getElementById('fileInput');

        // Click to select files
        uploadZone.addEventListener('click', () => {
            fileInput.click();
        });

        // File input change
        fileInput.addEventListener('change', (e) => {
            this.handleFiles(e.target.files);
        });

        // Drag and drop
        uploadZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadZone.classList.add('dragover');
        });

        uploadZone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            uploadZone.classList.remove('dragover');
        });

        uploadZone.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadZone.classList.remove('dragover');
            this.handleFiles(e.dataTransfer.files);
        });
    }

    async handleFiles(files) {
        const progressContainer = document.getElementById('uploadProgress');
        const progressFill = document.getElementById('progressFill');
        const progressText = document.getElementById('progressText');

        for (let file of files) {
            progressContainer.style.display = 'block';
            progressFill.style.width = '0%';
            progressText.textContent = '0%';

            const formData = new FormData();
            formData.append('file', file);
            formData.append('folder', this.currentPath);

            try {
                const xhr = new XMLHttpRequest();

                // Upload progress
                xhr.upload.addEventListener('progress', (e) => {
                    if (e.lengthComputable) {
                        const percentComplete = (e.loaded / e.total) * 100;
                        progressFill.style.width = percentComplete + '%';
                        progressText.textContent = Math.round(percentComplete) + '%';
                    }
                });

                xhr.addEventListener('load', () => {
                    if (xhr.status === 200) {
                        this.loadFiles();
                        progressContainer.style.display = 'none';
                    } else {
                        alert('Upload failed');
                        progressContainer.style.display = 'none';
                    }
                });

                xhr.addEventListener('error', () => {
                    alert('Upload failed');
                    progressContainer.style.display = 'none';
                });

                xhr.open('POST', '/upload');
                xhr.send(formData);

            } catch (error) {
                alert('Upload failed');
                progressContainer.style.display = 'none';
            }
        }
    }

    setupFolderManagement() {
        const createFolderBtn = document.getElementById('createFolderBtn');
        const newFolderName = document.getElementById('newFolderName');
        const upButton = document.getElementById('upButton');
        const refreshButton = document.getElementById('refreshButton');

        createFolderBtn.addEventListener('click', async () => {
            const folderName = newFolderName.value.trim();
            if (!folderName) {
                alert('Please enter a folder name');
                return;
            }

            try {
                const response = await fetch('/create-folder', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        folderName: folderName,
                        currentPath: this.currentPath
                    }),
                });

                if (response.ok) {
                    newFolderName.value = '';
                    this.loadFiles();
                } else {
                    const error = await response.json();
                    alert('Failed to create folder: ' + error.error);
                }
            } catch (error) {
                alert('Failed to create folder: ' + error.message);
            }
        });

        upButton.addEventListener('click', () => {
            if (this.currentPath) {
                const pathParts = this.currentPath.split('/').filter(p => p);
                pathParts.pop();
                this.currentPath = pathParts.join('/');
                this.loadFiles();
            }
        });

        refreshButton.addEventListener('click', () => {
            this.loadFiles();
        });
    }

    async loadFiles() {
        try {
            const response = await fetch(`/files?path=${encodeURIComponent(this.currentPath)}`);
            const data = await response.json();

            const fileList = document.getElementById('fileList');
            const currentPathDisplay = document.getElementById('currentPath');

            currentPathDisplay.textContent = '/' + this.currentPath;
            fileList.innerHTML = '';

            data.items.forEach(item => {
                const fileItem = this.createFileItem(item);
                fileList.appendChild(fileItem);
            });
        } catch (error) {
            // Handle error silently
        }
    }

    createFileItem(item) {
        const div = document.createElement('div');
        div.className = 'file-item';

        const fileInfo = document.createElement('div');
        fileInfo.className = 'file-info';

        const icon = document.createElement('div');
        icon.className = 'file-icon';
        icon.textContent = item.isDirectory ? '📁' : '📄';

        const details = document.createElement('div');
        details.className = 'file-details';

        const fileName = document.createElement('div');
        fileName.className = 'file-name';
        fileName.textContent = item.name;
        fileName.title = item.name; // Show full name on hover

        if (item.isDirectory) {
            fileName.addEventListener('click', () => {
                this.currentPath = item.path;
                this.loadFiles();
            });
        }

        const fileMeta = document.createElement('div');
        fileMeta.className = 'file-meta';
        fileMeta.textContent = item.isDirectory 
            ? 'Directory' 
            : `${this.formatFileSize(item.size)} • ${new Date(item.modified).toLocaleString()}`;

        details.appendChild(fileName);
        details.appendChild(fileMeta);

        fileInfo.appendChild(icon);
        fileInfo.appendChild(details);

        const actions = document.createElement('div');
        actions.className = 'file-actions';

        if (!item.isDirectory) {
            const viewBtn = document.createElement('button');
            viewBtn.textContent = '👁️';
            viewBtn.className = 'view';
            viewBtn.title = 'View';
            viewBtn.addEventListener('click', () => {
                this.openFileViewer(item);
            });
            actions.appendChild(viewBtn);

            const downloadBtn = document.createElement('button');
            downloadBtn.textContent = '⬇️';
            downloadBtn.className = 'download';
            downloadBtn.title = 'Download';
            downloadBtn.addEventListener('click', () => {
                window.open(`/download/${item.path}`, '_blank');
            });
            actions.appendChild(downloadBtn);
        }

        const moveBtn = document.createElement('button');
        moveBtn.textContent = '📁';
        moveBtn.className = 'move';
        moveBtn.title = 'Move';
        moveBtn.addEventListener('click', () => {
            this.showMoveDialog(item);
        });
        actions.appendChild(moveBtn);

        const deleteBtn = document.createElement('button');
        deleteBtn.textContent = '🗑️';
        deleteBtn.className = 'delete';
        deleteBtn.title = 'Delete';
        deleteBtn.addEventListener('click', async () => {
            if (confirm(`Are you sure you want to delete "${item.name}"?`)) {
                await this.deleteItem(item.path);
            }
        });
        actions.appendChild(deleteBtn);

        div.appendChild(fileInfo);
        div.appendChild(actions);

        return div;
    }

    async deleteItem(itemPath) {
        try {
            const response = await fetch(`/delete/${itemPath}`, {
                method: 'DELETE'
            });

            if (response.ok) {
                this.loadFiles();
            } else {
                const error = await response.json();
                alert('Failed to delete item: ' + error.error);
            }
        } catch (error) {
            alert('Failed to delete item: ' + error.message);
        }
    }

    setupPasteArea() {
        const textPaste = document.getElementById('textPaste');
        const saveTextBtn = document.getElementById('saveTextBtn');
        const clearTextBtn = document.getElementById('clearTextBtn');

        // Save text content
        saveTextBtn.addEventListener('click', async () => {
            const content = textPaste.value.trim();
            if (!content) {
                alert('No content to save');
                return;
            }

            await this.saveContent(content, 'text');
            textPaste.value = '';
        });

        // Clear text
        clearTextBtn.addEventListener('click', () => {
            textPaste.value = '';
        });
    }

    setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            // Ctrl+V for paste
            if (e.ctrlKey && e.key === 'v') {
                navigator.clipboard.read().then(async (clipboardItems) => {
                    for (const clipboardItem of clipboardItems) {
                        for (const type of clipboardItem.types) {
                            if (type.startsWith('image/')) {
                                const blob = await clipboardItem.getType(type);
                                const reader = new FileReader();
                                reader.onload = async (e) => {
                                    await this.saveContent(e.target.result, 'image', 'clipboard_image');
                                };
                                reader.readAsDataURL(blob);
                            } else if (type === 'text/plain') {
                                const text = await clipboardItem.getType(type);
                                const textContent = await text.text();
                                document.getElementById('textPaste').value = textContent;
                            }
                        }
                    }
                }).catch(err => {
                    // Handle clipboard error silently
                });
            }
        });
    }

    async saveContent(content, type, filename = null) {
        try {
            const response = await fetch('/paste', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    content: content,
                    type: type,
                    filename: filename
                }),
            });

            if (response.ok) {
                this.loadPastedContent();
            } else {
                const error = await response.json();
                alert('Failed to save content: ' + error.error);
            }
        } catch (error) {
            alert('Failed to save content: ' + error.message);
        }
    }


    createPastedItem(item) {
        const div = document.createElement('div');
        div.className = 'file-item';

        const fileInfo = document.createElement('div');
        fileInfo.className = 'file-info';

        const icon = document.createElement('div');
        icon.className = 'file-icon';
        icon.textContent = item.name.includes('image') || item.name.match(/\.(jpg|jpeg|png|gif|bmp|webp)$/i) ? '🖼️' : '📝';

        const details = document.createElement('div');
        details.className = 'file-details';

        const fileName = document.createElement('div');
        fileName.className = 'file-name';
        fileName.textContent = item.name;
        fileName.title = item.name; // Show full name on hover

        const fileMeta = document.createElement('div');
        fileMeta.className = 'file-meta';
        fileMeta.textContent = `${this.formatFileSize(item.size)} • ${new Date(item.modified).toLocaleString()}`;

        details.appendChild(fileName);
        details.appendChild(fileMeta);

        fileInfo.appendChild(icon);
        fileInfo.appendChild(details);

        const actions = document.createElement('div');
        actions.className = 'file-actions';

        const viewBtn = document.createElement('button');
        viewBtn.textContent = '👁️';
        viewBtn.className = 'view';
        viewBtn.title = 'View';
        viewBtn.addEventListener('click', () => {
            this.openFileViewer(item);
        });
        actions.appendChild(viewBtn);

        const downloadBtn = document.createElement('button');
        downloadBtn.textContent = '⬇️';
        downloadBtn.className = 'download';
        downloadBtn.title = 'Download';
        downloadBtn.addEventListener('click', () => {
            window.open(`/download/${item.path}`, '_blank');
        });
        actions.appendChild(downloadBtn);

        const deleteBtn = document.createElement('button');
        deleteBtn.textContent = '🗑️';
        deleteBtn.className = 'delete';
        deleteBtn.title = 'Delete';
        deleteBtn.addEventListener('click', async () => {
            if (confirm(`Are you sure you want to delete "${item.name}"?`)) {
                await this.deleteItem(item.path);
                this.loadPastedContent();
            }
        });
        actions.appendChild(deleteBtn);

        div.appendChild(fileInfo);
        div.appendChild(actions);

        return div;
    }

    setupFileViewer() {
        const modal = document.getElementById('fileViewerModal');
        const closeBtn = document.getElementById('closeViewer');
        const downloadBtn = document.getElementById('downloadFromViewer');

        closeBtn.addEventListener('click', () => {
            modal.style.display = 'none';
        });

        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.style.display = 'none';
            }
        });

        downloadBtn.addEventListener('click', () => {
            const filePath = downloadBtn.dataset.filePath;
            if (filePath) {
                window.open(`/download/${filePath}`, '_blank');
            }
        });
    }

    setupCollapsibleSections() {
        const pasteHistoryHeader = document.getElementById('pasteHistoryHeader');
        const pastedList = document.getElementById('pastedList');
        const arrow = pasteHistoryHeader.querySelector('.collapse-arrow');

        pasteHistoryHeader.addEventListener('click', () => {
            const isCollapsed = pastedList.classList.contains('collapsed');
            
            if (isCollapsed) {
                pastedList.classList.remove('collapsed');
                arrow.classList.remove('collapsed');
            } else {
                pastedList.classList.add('collapsed');
                arrow.classList.add('collapsed');
            }
        });
    }

    async openFileViewer(item) {
        const modal = document.getElementById('fileViewerModal');
        const fileName = document.getElementById('viewerFileName');
        const content = document.getElementById('fileViewerContent');
        const downloadBtn = document.getElementById('downloadFromViewer');

        fileName.textContent = item.name;
        downloadBtn.dataset.filePath = item.path;
        content.innerHTML = '<div class="file-viewer-loading">Loading...</div>';
        modal.style.display = 'block';

        try {
            const fileExtension = item.name.split('.').pop().toLowerCase();
            const filePath = `/download/${item.path}`;

            if (this.isImageFile(fileExtension)) {
                const img = document.createElement('img');
                img.src = filePath;
                img.alt = item.name;
                img.onerror = () => {
                    content.innerHTML = '<div class="file-viewer-error">Failed to load image</div>';
                };
                content.innerHTML = '';
                content.appendChild(img);
            } else if (this.isVideoFile(fileExtension)) {
                content.innerHTML = `<video controls><source src="${filePath}" type="video/${fileExtension}">Your browser does not support video playback.</video>`;
            } else if (this.isAudioFile(fileExtension)) {
                content.innerHTML = `<audio controls><source src="${filePath}" type="audio/${fileExtension}">Your browser does not support audio playback.</audio>`;
            } else if (this.isTextFile(fileExtension)) {
                try {
                    const response = await fetch(filePath);
                    if (!response.ok) {
                        throw new Error('Failed to fetch file');
                    }
                    const text = await response.text();
                    content.innerHTML = `<pre>${this.escapeHtml(text)}</pre>`;
                } catch (error) {
                    content.innerHTML = '<div class="file-viewer-error">Failed to load text file</div>';
                }
            } else if (fileExtension === 'pdf') {
                content.innerHTML = `<embed src="${filePath}" type="application/pdf" width="100%" height="100%" />`;
            } else {
                content.innerHTML = '<div class="file-viewer-error">Preview not available for this file type.<br>Use the download button to get the file.</div>';
            }
        } catch (error) {
            content.innerHTML = '<div class="file-viewer-error">Failed to load file preview</div>';
        }
    }

    isImageFile(ext) {
        return ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg'].includes(ext);
    }

    isVideoFile(ext) {
        return ['mp4', 'webm', 'ogg', 'avi', 'mov'].includes(ext);
    }

    isAudioFile(ext) {
        return ['mp3', 'wav', 'ogg', 'aac', 'm4a'].includes(ext);
    }

    isTextFile(ext) {
        return ['txt', 'js', 'css', 'html', 'json', 'xml', 'md', 'py', 'java', 'cpp', 'c', 'php', 'rb', 'go', 'rs', 'sql', 'yml', 'yaml', 'log'].includes(ext);
    }

    escapeHtml(unsafe) {
        return unsafe
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    async loadPastedContent() {
        try {
            const response = await fetch('/pasted');
            const data = await response.json();

            const pastedList = document.getElementById('pastedList');
            pastedList.innerHTML = '';

            // Limit to last 10 items, sorted by modified date (newest first)
            const sortedItems = data.items
                .sort((a, b) => new Date(b.modified) - new Date(a.modified))
                .slice(0, 10);

            sortedItems.forEach(item => {
                const fileItem = this.createPastedItem(item);
                pastedList.appendChild(fileItem);
            });
        } catch (error) {
            // Handle error silently
        }
    }

    async showMoveDialog(item) {
        const modal = document.getElementById('moveModal');
        const fileName = document.getElementById('moveFileName');
        const description = document.getElementById('moveItemDescription');
        const folderTree = document.getElementById('folderTree');
        const confirmBtn = document.getElementById('confirmMove');
        const cancelBtn = document.getElementById('cancelMove');
        const closeBtn = document.getElementById('closeMoveDialog');
        const newFolderInput = document.getElementById('newMoveFolder');
        const createMoveBtn = document.getElementById('createMoveFolder');

        this.moveItem = item;
        this.selectedDestination = '';

        fileName.textContent = `Move "${item.name}"`;
        description.textContent = `Select destination folder for "${item.name}":`;
        
        // Load folder tree
        await this.loadFolderTree(folderTree);
        
        confirmBtn.disabled = true;
        modal.style.display = 'block';

        // Event listeners
        const closeDialog = () => {
            modal.style.display = 'none';
            this.moveItem = null;
            this.selectedDestination = '';
        };

        closeBtn.onclick = closeDialog;
        cancelBtn.onclick = closeDialog;
        
        modal.onclick = (e) => {
            if (e.target === modal) closeDialog();
        };

        confirmBtn.onclick = async () => {
            if (this.selectedDestination !== null) {
                await this.moveItemToFolder(this.moveItem, this.selectedDestination);
                closeDialog();
            }
        };

        createMoveBtn.onclick = async () => {
            const newFolderName = newFolderInput.value.trim();
            if (newFolderName) {
                const newFolderPath = this.currentPath ? `${this.currentPath}/${newFolderName}` : newFolderName;
                await this.moveItemToFolder(this.moveItem, newFolderPath, true);
                closeDialog();
            }
        };
    }

    async loadFolderTree(container) {
        try {
            const folders = await this.getAllFolders();
            container.innerHTML = '';

            // Add root folder option
            const rootItem = document.createElement('div');
            rootItem.className = 'folder-item';
            rootItem.innerHTML = `
                <span class="folder-icon">📁</span>
                <span class="folder-path">/</span>
            `;
            rootItem.onclick = () => {
                container.querySelectorAll('.folder-item').forEach(item => item.classList.remove('selected'));
                rootItem.classList.add('selected');
                this.selectedDestination = '';
                document.getElementById('confirmMove').disabled = false;
            };
            container.appendChild(rootItem);

            folders.forEach(folder => {
                const folderItem = document.createElement('div');
                folderItem.className = 'folder-item';
                folderItem.innerHTML = `
                    <span class="folder-icon">📁</span>
                    <span class="folder-path">/${folder}</span>
                `;
                folderItem.onclick = () => {
                    container.querySelectorAll('.folder-item').forEach(item => item.classList.remove('selected'));
                    folderItem.classList.add('selected');
                    this.selectedDestination = folder;
                    document.getElementById('confirmMove').disabled = false;
                };
                container.appendChild(folderItem);
            });
        } catch (error) {
            container.innerHTML = '<div class="file-viewer-error">Failed to load folders</div>';
        }
    }

    async getAllFolders(path = '') {
        try {
            const response = await fetch(`/files?path=${encodeURIComponent(path)}`);
            const data = await response.json();
            
            let folders = [];
            
            for (const item of data.items) {
                if (item.isDirectory) {
                    const fullPath = path ? `${path}/${item.name}` : item.name;
                    folders.push(fullPath);
                    
                    // Recursively get subfolders
                    const subFolders = await this.getAllFolders(fullPath);
                    folders = folders.concat(subFolders);
                }
            }
            
            return folders;
        } catch (error) {
            return [];
        }
    }

    async moveItemToFolder(item, destinationPath, createFolder = false) {
        try {
            const itemName = item.name;
            const sourcePath = item.path.replace(/\\/g, '/');
            const finalDestination = destinationPath ? `${destinationPath}/${itemName}` : itemName;


            const response = await fetch('/move', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    sourcePath: sourcePath,
                    destinationPath: finalDestination
                }),
            });

            if (response.ok) {
                try {
                    const result = await response.json();
                    this.loadFiles();
                    alert(`Item moved successfully to /${result.newPath}`);
                } catch (parseError) {
                    this.loadFiles();
                    alert('Item moved successfully');
                }
            } else {
                // Read the response body once and determine if it's JSON or HTML
                const responseText = await response.text();
                let errorMessage = 'Failed to move item';
                
                try {
                    const errorData = JSON.parse(responseText);
                    errorMessage = 'Failed to move item: ' + errorData.error;
                } catch (jsonError) {
                    errorMessage = 'Failed to move item';
                }
                alert(errorMessage);
            }
        } catch (error) {
            alert('Failed to move item: ' + error.message);
        }
    }

    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }
}

// Initialize the application
document.addEventListener('DOMContentLoaded', () => {
    new SecurityFileTransfer();
});