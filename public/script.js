class ModernSlipstream {
    constructor() {
        this.currentPath = '';
        this.selectedFiles = new Set();
        this.viewMode = 'list'; // Always list view
        this.theme = 'dark';
        this.sortBy = 'name';
        this.searchQuery = '';
        this.isLoading = false;
        this.isLoadingFiles = false;
        
        this.init();
    }

    init() {
        this.setupUI();
        this.setupFileUpload();
        this.setupFolderManagement();
        this.setupPasteArea();
        this.setupFileViewer();
        this.setupCollapsibleSections();
        this.setupKeyboardShortcuts();
        this.setupSearch();
        this.setupBulkActions();
        this.setupThemeToggle();
        this.setupClearPasteHistory();
        this.setupToastSystem();
        
        // Initial load
        this.updateStats();
        this.loadFiles();
        this.loadPastedContent();
    }

    // UI Setup
    setupUI() {
        // Initialize Feather icons
        if (typeof feather !== 'undefined') {
            feather.replace();
        }
        
        // Set initial theme
        document.body.setAttribute('data-theme', this.theme);
        
        // Update paste count display
        this.updatePasteCount();
    }

    setupToastSystem() {
        this.toastContainer = document.getElementById('toastContainer');
    }

    showToast(message, title = '', type = 'info', duration = 4000) {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        toast.innerHTML = `
            <div class="toast-content">
                ${title ? `<div class="toast-title">${title}</div>` : ''}
                <div class="toast-message">${message}</div>
            </div>
            <button class="toast-close" onclick="this.parentElement.remove()">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
            </button>
        `;
        
        this.toastContainer.appendChild(toast);
        
        // Auto-remove after duration
        if (duration > 0) {
            setTimeout(() => {
                if (toast.parentElement) {
                    toast.style.animation = 'toastSlideOut 0.3s ease';
                    setTimeout(() => toast.remove(), 300);
                }
            }, duration);
        }
    }

    showLoading(message = 'Processing...') {
        const overlay = document.getElementById('loadingOverlay');
        overlay.querySelector('p').textContent = message;
        overlay.classList.remove('hidden');
        this.isLoading = true;
    }

    hideLoading() {
        document.getElementById('loadingOverlay').classList.add('hidden');
        this.isLoading = false;
    }

    setupThemeToggle() {
        const themeToggle = document.getElementById('themeToggle');
        themeToggle.addEventListener('click', () => {
            this.theme = this.theme === 'dark' ? 'light' : 'dark';
            document.body.setAttribute('data-theme', this.theme);
            this.updateThemeIcon();
            
            this.showToast(
                `Switched to ${this.theme} theme`,
                'Theme Changed',
                'success'
            );
        });
        
        this.updateThemeIcon();
    }

    updateThemeIcon() {
        const themeToggle = document.getElementById('themeToggle');
        const icon = this.theme === 'dark' ? 
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>' :
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
        themeToggle.innerHTML = icon;
    }

    setupClearPasteHistory() {
        const clearBtn = document.getElementById('clearPasteHistory');
        clearBtn.addEventListener('click', async (e) => {
            e.stopPropagation(); // Prevent collapsible header click
            
            if (confirm('Are you sure you want to clear all paste history?')) {
                this.showLoading('Clearing paste history...');
                
                try {
                    // Get all pasted items and delete them
                    const response = await fetch('/pasted');
                    const data = await response.json();
                    
                    let successCount = 0;
                    let errorCount = 0;
                    
                    for (const item of data.items || []) {
                        try {
                            const deleteResponse = await fetch(`/delete/${item.path}`, { method: 'DELETE' });
                            if (deleteResponse.ok) {
                                successCount++;
                            } else {
                                errorCount++;
                            }
                        } catch (error) {
                            errorCount++;
                        }
                    }
                    
                    await this.loadPastedContent();
                    await this.loadFiles();  // Also refresh main file list
                    this.updateStats();
                    
                    if (successCount > 0) {
                        this.showToast(`Cleared ${successCount} paste history items`, 'History Cleared', 'success');
                    }
                    if (errorCount > 0) {
                        this.showToast(`Failed to clear ${errorCount} items`, 'Clear Error', 'warning');
                    }
                    
                } catch (error) {
                    this.showToast('Failed to clear paste history: ' + error.message, 'Clear Error', 'error');
                } finally {
                    this.hideLoading();
                }
            }
        });
    }

    updateViewMode() {
        const fileList = document.getElementById('fileList');
        fileList.className = 'file-list modern';
    }

    setupSearch() {
        const searchInput = document.getElementById('searchInput');
        const sortSelect = document.getElementById('sortSelect');
        
        // Debounced search
        let searchTimeout;
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                this.searchQuery = e.target.value.toLowerCase().trim();
                this.filterAndSortFiles();
            }, 300);
        });
        
        sortSelect.addEventListener('change', (e) => {
            this.sortBy = e.target.value;
            this.filterAndSortFiles();
        });
    }

    setupBulkActions() {
        document.getElementById('bulkDownload').addEventListener('click', () => {
            this.bulkDownload();
        });
        
        document.getElementById('bulkMove').addEventListener('click', () => {
            this.bulkMove();
        });
        
        document.getElementById('bulkDelete').addEventListener('click', () => {
            this.bulkDelete();
        });
        
        document.getElementById('clearSelection').addEventListener('click', () => {
            this.clearSelection();
        });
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
            // Clear the input so the same file can be selected again
            fileInput.value = '';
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
        const progressArea = document.getElementById('uploadProgress');
        const uploadQueue = document.getElementById('uploadQueue');
        
        progressArea.classList.remove('hidden');
        uploadQueue.innerHTML = '';

        for (let file of files) {
            const fileItem = this.createUploadItem(file);
            uploadQueue.appendChild(fileItem);
            
            await this.uploadFile(file, fileItem);
        }
        
        // Final refresh after all uploads complete
        await this.loadFiles();
        this.updateStats();
        
        setTimeout(() => {
            progressArea.classList.add('hidden');
        }, 2000);
    }

    createUploadItem(file) {
        const div = document.createElement('div');
        div.className = 'upload-item';
        div.innerHTML = `
            <div class="upload-info">
                <div class="upload-name">${file.name}</div>
                <div class="upload-size">${this.formatFileSize(file.size)}</div>
            </div>
            <div class="upload-progress">
                <div class="upload-progress-bar">
                    <div class="upload-progress-fill" style="width: 0%"></div>
                </div>
                <div class="upload-status">0%</div>
            </div>
        `;
        return div;
    }

    async uploadFile(file, itemElement) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('folder', this.currentPath);

        const progressFill = itemElement.querySelector('.upload-progress-fill');
        const statusText = itemElement.querySelector('.upload-status');

        return new Promise((resolve, reject) => {
            try {
                const xhr = new XMLHttpRequest();

                xhr.upload.addEventListener('progress', (e) => {
                    if (e.lengthComputable) {
                        const percentComplete = (e.loaded / e.total) * 100;
                        progressFill.style.width = percentComplete + '%';
                        statusText.textContent = Math.round(percentComplete) + '%';
                    }
                });

                xhr.addEventListener('load', () => {
                    if (xhr.status === 200) {
                        statusText.textContent = 'Complete';
                        itemElement.classList.add('upload-complete');
                        
                        // Parse response to check for duplicates
                        try {
                            const response = JSON.parse(xhr.responseText);
                            if (response.isDuplicate) {
                                this.showToast(
                                    `${file.name} uploaded as ${response.filename} (duplicate detected)`, 
                                    'Duplicate File Upload', 
                                    'warning'
                                );
                            } else {
                                this.showToast(`${file.name} uploaded successfully`, 'Upload Complete', 'success');
                            }
                        } catch (e) {
                            // Fallback if JSON parsing fails
                            this.showToast(`${file.name} uploaded successfully`, 'Upload Complete', 'success');
                        }
                        
                        resolve(true);
                    } else {
                        statusText.textContent = 'Failed';
                        itemElement.classList.add('upload-error');
                        this.showToast(`Failed to upload ${file.name}`, 'Upload Error', 'error');
                        resolve(false);
                    }
                });

                xhr.addEventListener('error', () => {
                    statusText.textContent = 'Failed';
                    itemElement.classList.add('upload-error');
                    this.showToast(`Failed to upload ${file.name}`, 'Upload Error', 'error');
                    resolve(false);
                });

                xhr.open('POST', '/upload');
                xhr.send(formData);

            } catch (error) {
                statusText.textContent = 'Failed';
                itemElement.classList.add('upload-error');
                this.showToast(`Failed to upload ${file.name}`, 'Upload Error', 'error');
                resolve(false);
            }
        });
    }

    setupFolderManagement() {
        const createFolderBtn = document.getElementById('createFolderBtn');
        const newFolderName = document.getElementById('newFolderName');
        const refreshButton = document.getElementById('refreshButton');

        // Defensive check for elements that might not exist due to proxying issues
        if (!createFolderBtn || !newFolderName || !refreshButton) {
            console.warn('Folder management elements not found, retrying in 1 second...');
            setTimeout(() => this.setupFolderManagement(), 1000);
            return;
        }

        createFolderBtn.addEventListener('click', async () => {
            const folderName = newFolderName.value.trim();
            if (!folderName) {
                this.showToast('Please enter a folder name', 'Validation Error', 'warning');
                return;
            }

            this.showLoading('Creating folder...');
            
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
                    await this.loadFiles();
                    this.updateStats();
                    this.showToast(`Folder "${folderName}" created successfully`, 'Folder Created', 'success');
                } else {
                    const error = await response.json();
                    this.showToast('Failed to create folder: ' + error.error, 'Error', 'error');
                }
            } catch (error) {
                this.showToast('Failed to create folder: ' + error.message, 'Error', 'error');
            } finally {
                this.hideLoading();
            }
        });

        refreshButton.addEventListener('click', async () => {
            await this.loadFiles();
            await this.loadPastedContent();
            this.updateStats();
            this.showToast('Files refreshed', 'Refresh', 'info');
        });
        
        // Handle Enter key in folder input
        newFolderName.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                createFolderBtn.click();
            }
        });
    }

    async loadFiles() {
        if (this.isLoadingFiles) return;
        
        this.isLoadingFiles = true;
        this.showSkeleton();
        
        try {
            const response = await fetch(`/files?path=${encodeURIComponent(this.currentPath)}`);
            const data = await response.json();

            this.currentFiles = data.items || [];
            this.updateBreadcrumb();
            this.filterAndSortFiles();
            this.updateStats();
            
        } catch (error) {
            this.showToast('Failed to load files', 'Error', 'error');
            this.showEmptyState();
        } finally {
            this.hideSkeleton();
            this.isLoadingFiles = false;
        }
    }

    filterAndSortFiles() {
        let filteredFiles = this.currentFiles || [];
        
        // Apply search filter
        if (this.searchQuery) {
            filteredFiles = filteredFiles.filter(item => 
                item.name.toLowerCase().includes(this.searchQuery)
            );
        }
        
        // Apply sorting - always put directories first
        filteredFiles.sort((a, b) => {
            // Always put directories first
            if (a.isDirectory !== b.isDirectory) {
                return a.isDirectory ? -1 : 1;
            }
            
            // Then sort by selected criteria
            switch (this.sortBy) {
                case 'name':
                    return a.name.localeCompare(b.name);
                case 'date':
                    return new Date(b.modified) - new Date(a.modified);
                case 'size':
                    return b.size - a.size;
                case 'type':
                    return this.getFileExtension(a.name).localeCompare(this.getFileExtension(b.name));
                default:
                    return 0;
            }
        });
        
        this.renderFiles(filteredFiles);
    }

    renderFiles(files) {
        const fileList = document.getElementById('fileList');
        const emptyState = document.getElementById('emptyState');
        
        if (files.length === 0) {
            this.showEmptyState();
            return;
        }
        
        emptyState.classList.add('hidden');
        fileList.innerHTML = '';
        
        files.forEach(item => {
            const fileItem = this.createFileItem(item);
            fileList.appendChild(fileItem);
        });
    }

    createFileItem(item) {
        const div = document.createElement('div');
        div.className = 'file-item';
        div.dataset.path = item.path;
        
        // Add selection checkbox for files (not directories in some contexts)
        const selectionCheckbox = `
            <input type="checkbox" class="file-select" 
                   onchange="app.toggleFileSelection('${item.path}')"
                   style="position: absolute; top: 8px; left: 8px;">
        `;

        const fileInfo = document.createElement('div');
        fileInfo.className = 'file-info';

        const icon = document.createElement('div');
        icon.className = 'file-icon';
        icon.innerHTML = this.getFileIcon(item);

        const details = document.createElement('div');
        details.className = 'file-details';

        const fileName = document.createElement('div');
        fileName.className = 'file-name';
        fileName.textContent = item.name;
        fileName.title = item.name;

        if (item.isDirectory) {
            fileName.addEventListener('click', () => {
                this.navigateToFolder(item.path);
            });
        } else {
            fileName.addEventListener('click', () => {
                this.openFileViewer(item);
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
            // View button
            const viewBtn = this.createActionButton(
                'view',
                '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
                'View',
                () => this.openFileViewer(item)
            );
            actions.appendChild(viewBtn);

            // Download button
            const downloadBtn = this.createActionButton(
                'download',
                '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7,10 12,15 17,10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>',
                'Download',
                () => window.open(`/download/${item.path}`, '_blank')
            );
            actions.appendChild(downloadBtn);
        }

        // Move button
        const moveBtn = this.createActionButton(
            'move',
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l18 18"></path><path d="M6 21L21 6"></path><path d="M3 10L10 3"></path><path d="M14 21l7-7"></path></svg>',
            'Move',
            () => this.showMoveDialog(item)
        );
        actions.appendChild(moveBtn);

        // Delete button
        const deleteBtn = this.createActionButton(
            'delete',
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3,6 5,6 21,6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
            'Delete',
            async () => {
                if (confirm(`Are you sure you want to delete "${item.name}"?`)) {
                    await this.deleteItem(item.path);
                }
            }
        );
        actions.appendChild(deleteBtn);

        div.innerHTML = selectionCheckbox;
        div.appendChild(fileInfo);
        div.appendChild(actions);

        return div;
    }

    createActionButton(className, iconSvg, title, onClick) {
        const button = document.createElement('button');
        button.className = className;
        button.innerHTML = iconSvg;
        button.title = title;
        button.addEventListener('click', onClick);
        return button;
    }

    getFileIcon(item) {
        if (item.isDirectory) {
            return '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';
        }
        
        const ext = this.getFileExtension(item.name);
        const iconMap = {
            // Images
            'jpg': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21,15 16,10 5,21"></polyline></svg>',
            'jpeg': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21,15 16,10 5,21"></polyline></svg>',
            'png': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21,15 16,10 5,21"></polyline></svg>',
            'gif': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21,15 16,10 5,21"></polyline></svg>',
            
            // Documents
            'pdf': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"></path></svg>',
            'doc': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"></path></svg>',
            'docx': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"></path></svg>',
            'txt': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"></path></svg>',
            
            // Code files
            'js': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16,18 22,12 16,6"></polyline><polyline points="8,6 2,12 8,18"></polyline></svg>',
            'html': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16,18 22,12 16,6"></polyline><polyline points="8,6 2,12 8,18"></polyline></svg>',
            'css': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16,18 22,12 16,6"></polyline><polyline points="8,6 2,12 8,18"></polyline></svg>',
            'json': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16,18 22,12 16,6"></polyline><polyline points="8,6 2,12 8,18"></polyline></svg>',
            
            // Archives
            'zip': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 22h2a2 2 0 0 0 2-2V7.5L14.5 2H6a2 2 0 0 0-2 2v3"></path><polyline points="14,2 14,8 20,8"></polyline><path d="M10 20v-1a2 2 0 1 1 4 0v1a2 2 0 1 1-4 0Z"></path><path d="M10 7h4"></path><path d="M10 11h4"></path></svg>',
            'rar': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 22h2a2 2 0 0 0 2-2V7.5L14.5 2H6a2 2 0 0 0-2 2v3"></path><polyline points="14,2 14,8 20,8"></polyline><path d="M10 20v-1a2 2 0 1 1 4 0v1a2 2 0 1 1-4 0Z"></path><path d="M10 7h4"></path><path d="M10 11h4"></path></svg>',
            
            // Video
            'mp4': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23,12 8,21 8,3 23,12"></polygon></svg>',
            'avi': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23,12 8,21 8,3 23,12"></polygon></svg>',
            'mov': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23,12 8,21 8,3 23,12"></polygon></svg>',
            
            // Audio
            'mp3': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>',
            'wav': '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>',
        };
        
        return iconMap[ext] || '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"></path></svg>';
    }

    getFileExtension(filename) {
        return filename.split('.').pop().toLowerCase();
    }

    navigateToFolder(path) {
        this.currentPath = path;
        this.clearSelection();
        this.loadFiles();
    }

    updateBreadcrumb() {
        const breadcrumb = document.getElementById('breadcrumb');
        breadcrumb.innerHTML = '';
        
        // Root breadcrumb
        const rootCrumb = document.createElement('span');
        rootCrumb.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9,22 9,12 15,12 15,22"></polyline></svg>';
        rootCrumb.style.cursor = 'pointer';
        rootCrumb.addEventListener('click', () => {
            this.navigateToFolder('');
        });
        breadcrumb.appendChild(rootCrumb);
        
        if (this.currentPath) {
            const pathParts = this.currentPath.split('/').filter(p => p);
            let currentPath = '';
            
            pathParts.forEach((part, index) => {
                currentPath += (index > 0 ? '/' : '') + part;
                
                const separator = document.createElement('span');
                separator.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9,18 15,12 9,6"></polyline></svg>';
                separator.style.margin = '0 8px';
                separator.style.opacity = '0.5';
                breadcrumb.appendChild(separator);
                
                const crumb = document.createElement('span');
                crumb.textContent = part;
                crumb.style.cursor = 'pointer';
                crumb.style.padding = '4px 8px';
                crumb.style.borderRadius = '4px';
                crumb.style.transition = 'background-color 0.2s ease';
                
                const fullPath = currentPath;
                crumb.addEventListener('click', () => {
                    this.navigateToFolder(fullPath);
                });
                
                crumb.addEventListener('mouseenter', () => {
                    crumb.style.backgroundColor = 'var(--bg-elevated)';
                });
                
                crumb.addEventListener('mouseleave', () => {
                    crumb.style.backgroundColor = 'transparent';
                });
                
                breadcrumb.appendChild(crumb);
            });
        }
    }

    // File selection and bulk operations
    toggleFileSelection(path) {
        if (this.selectedFiles.has(path)) {
            this.selectedFiles.delete(path);
        } else {
            this.selectedFiles.add(path);
        }
        
        this.updateBulkActions();
    }

    clearSelection() {
        this.selectedFiles.clear();
        this.updateBulkActions();
        
        // Uncheck all checkboxes
        document.querySelectorAll('.file-select').forEach(cb => {
            cb.checked = false;
        });
    }

    updateBulkActions() {
        const bulkActions = document.getElementById('bulkActions');
        const selectedCount = document.getElementById('selectedCount');
        
        if (this.selectedFiles.size > 0) {
            bulkActions.classList.remove('hidden');
            selectedCount.textContent = this.selectedFiles.size;
        } else {
            bulkActions.classList.add('hidden');
        }
    }

    async bulkDownload() {
        if (this.selectedFiles.size === 0) return;
        
        if (this.selectedFiles.size === 1) {
            // Single file - direct download
            const filePath = Array.from(this.selectedFiles)[0];
            window.open(`/download/${filePath}`, '_blank');
            return;
        }
        
        // Multiple files - create zip
        this.showLoading('Creating zip file...');
        
        try {
            const response = await fetch('/bulk-download', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    files: Array.from(this.selectedFiles)
                }),
            });
            
            if (response.ok) {
                // Create blob from response and trigger download
                const blob = await response.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `slipstream_files_${Date.now()}.zip`;
                document.body.appendChild(a);
                a.click();
                window.URL.revokeObjectURL(url);
                document.body.removeChild(a);
                
                this.showToast(`Downloaded ${this.selectedFiles.size} files as zip`, 'Bulk Download', 'success');
            } else {
                const error = await response.json();
                this.showToast('Failed to create zip: ' + error.error, 'Download Error', 'error');
            }
        } catch (error) {
            this.showToast('Failed to download files: ' + error.message, 'Download Error', 'error');
        } finally {
            this.hideLoading();
        }
    }

    async bulkMove() {
        if (this.selectedFiles.size === 0) return;
        
        // Show folder selection dialog
        await this.showBulkMoveDialog();
    }

    async showBulkMoveDialog() {
        const modal = document.getElementById('moveModal');
        const fileName = document.getElementById('moveFileName');
        const description = document.getElementById('moveItemDescription');
        const folderTree = document.getElementById('folderTree');
        const confirmBtn = document.getElementById('confirmMove');
        const cancelBtn = document.getElementById('cancelMove');
        const closeBtn = document.getElementById('closeMoveDialog');
        const newFolderInput = document.getElementById('newMoveFolder');
        const createMoveBtn = document.getElementById('createMoveFolder');

        this.selectedDestination = '';

        fileName.textContent = `Move ${this.selectedFiles.size} items`;
        description.textContent = `Select destination folder for ${this.selectedFiles.size} selected items:`;
        
        // Load folder tree
        await this.loadFolderTree(folderTree);
        
        confirmBtn.disabled = true;
        modal.style.display = 'block';

        // Event listeners
        const closeDialog = () => {
            modal.style.display = 'none';
            this.selectedDestination = '';
        };

        closeBtn.onclick = closeDialog;
        cancelBtn.onclick = closeDialog;
        
        modal.onclick = (e) => {
            if (e.target === modal) closeDialog();
        };

        confirmBtn.onclick = async () => {
            if (this.selectedDestination !== null) {
                await this.bulkMoveToFolder(this.selectedDestination);
                closeDialog();
            }
        };

        createMoveBtn.onclick = async () => {
            const newFolderName = newFolderInput.value.trim();
            if (newFolderName) {
                const newFolderPath = this.currentPath ? `${this.currentPath}/${newFolderName}` : newFolderName;
                await this.bulkMoveToFolder(newFolderPath, true);
                closeDialog();
            }
        };
    }

    async bulkMoveToFolder(destinationPath, createFolder = false) {
        this.showLoading('Moving files...');
        
        try {
            const response = await fetch('/bulk-move', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    files: Array.from(this.selectedFiles),
                    destinationPath: destinationPath
                }),
            });

            if (response.ok) {
                const result = await response.json();
                this.clearSelection();
                await this.loadFiles();
                this.updateStats();
                
                if (result.successCount > 0) {
                    this.showToast(
                        `Moved ${result.successCount} files successfully${result.errorCount > 0 ? `, ${result.errorCount} failed` : ''}`, 
                        'Bulk Move Complete', 
                        result.errorCount > 0 ? 'warning' : 'success'
                    );
                }
                
                if (result.errorCount > 0 && result.successCount === 0) {
                    this.showToast(`Failed to move ${result.errorCount} files`, 'Move Error', 'error');
                }
            } else {
                const error = await response.json();
                this.showToast('Failed to move files: ' + error.error, 'Move Error', 'error');
            }
        } catch (error) {
            this.showToast('Failed to move files: ' + error.message, 'Move Error', 'error');
        } finally {
            this.hideLoading();
        }
    }

    async bulkDelete() {
        if (this.selectedFiles.size === 0) return;
        
        if (confirm(`Are you sure you want to delete ${this.selectedFiles.size} selected items?`)) {
            this.showLoading('Deleting files...');
            
            let successCount = 0;
            let errorCount = 0;
            
            for (const path of this.selectedFiles) {
                try {
                    const response = await fetch(`/delete/${path}`, { method: 'DELETE' });
                    if (response.ok) {
                        successCount++;
                    } else {
                        errorCount++;
                    }
                } catch (error) {
                    errorCount++;
                }
            }
            
            this.clearSelection();
            await this.loadFiles();
            this.updateStats();
            this.hideLoading();
            
            if (successCount > 0) {
                this.showToast(`${successCount} items deleted successfully`, 'Bulk Delete', 'success');
            }
            if (errorCount > 0) {
                this.showToast(`Failed to delete ${errorCount} items`, 'Delete Error', 'error');
            }
        }
    }

    async deleteItem(itemPath) {
        this.showLoading('Deleting item...');
        
        try {
            const response = await fetch(`/delete/${itemPath}`, { method: 'DELETE' });

            if (response.ok) {
                // Clear selection if this item was selected
                this.selectedFiles.delete(itemPath);
                this.updateBulkActions();
                
                // Refresh file list
                await this.loadFiles();
                this.updateStats();
                this.showToast('Item deleted successfully', 'Delete', 'success');
            } else {
                const error = await response.json();
                this.showToast('Failed to delete item: ' + error.error, 'Delete Error', 'error');
            }
        } catch (error) {
            this.showToast('Failed to delete item: ' + error.message, 'Delete Error', 'error');
        } finally {
            this.hideLoading();
        }
    }

    // Skeleton loading
    showSkeleton() {
        const skeleton = document.getElementById('fileSkeleton');
        const fileList = document.getElementById('fileList');
        const emptyState = document.getElementById('emptyState');
        
        skeleton.classList.remove('hidden');
        fileList.innerHTML = '';
        emptyState.classList.add('hidden');
    }

    hideSkeleton() {
        document.getElementById('fileSkeleton').classList.add('hidden');
    }

    showEmptyState() {
        const emptyState = document.getElementById('emptyState');
        const fileList = document.getElementById('fileList');
        
        emptyState.classList.remove('hidden');
        fileList.innerHTML = '';
    }

    // Statistics
    async updateStats() {
        try {
            const response = await fetch('/files?path=');
            const data = await response.json();
            
            const totalFiles = this.countAllFiles(data.items || []);
            const totalStorage = this.calculateTotalStorage(data.items || []);
            const recentUploads = this.countRecentUploads(data.items || []);
            
            document.getElementById('totalFiles').textContent = totalFiles;
            document.getElementById('totalStorage').textContent = this.formatFileSize(totalStorage);
            document.getElementById('recentUploads').textContent = recentUploads;
            
        } catch (error) {
            // Handle silently
        }
    }

    countAllFiles(items) {
        return items.filter(item => !item.isDirectory).length;
    }

    calculateTotalStorage(items) {
        return items
            .filter(item => !item.isDirectory)
            .reduce((total, item) => total + (item.size || 0), 0);
    }

    countRecentUploads(items) {
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        return items.filter(item => 
            !item.isDirectory && new Date(item.modified) > oneDayAgo
        ).length;
    }

    setupPasteArea() {
        const textPaste = document.getElementById('textPaste');
        const saveTextBtn = document.getElementById('saveTextBtn');
        const clearTextBtn = document.getElementById('clearTextBtn');
        const pasteFromClipboard = document.getElementById('pasteFromClipboard');

        // Save text content
        saveTextBtn.addEventListener('click', async () => {
            const content = textPaste.value.trim();
            if (!content) {
                this.showToast('No content to save', 'Validation Error', 'warning');
                return;
            }

            this.showLoading('Saving content...');
            await this.saveContent(content, 'text');
            textPaste.value = '';
            this.hideLoading();
        });

        // Clear text
        clearTextBtn.addEventListener('click', () => {
            textPaste.value = '';
        });

        // Paste from clipboard
        pasteFromClipboard.addEventListener('click', async () => {
            try {
                const text = await navigator.clipboard.readText();
                textPaste.value = text;
                this.showToast('Content pasted from clipboard', 'Paste', 'success');
            } catch (error) {
                this.showToast('Failed to read from clipboard', 'Clipboard Error', 'error');
            }
        });
    }

    setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            // Ctrl+V for paste
            if (e.ctrlKey && e.key === 'v' && !this.isInputFocused()) {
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
                                this.showToast('Content pasted from clipboard', 'Paste', 'success');
                            }
                        }
                    }
                }).catch(err => {
                    // Handle clipboard error silently
                });
            }
            
            // Escape to clear selection
            if (e.key === 'Escape') {
                this.clearSelection();
            }
            
            // Delete selected files
            if (e.key === 'Delete' && this.selectedFiles.size > 0) {
                this.bulkDelete();
            }
        });
    }

    isInputFocused() {
        const activeElement = document.activeElement;
        return activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA';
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
                await this.loadPastedContent();
                await this.loadFiles();  // Also refresh main file list
                this.updateStats();
                this.showToast('Content saved successfully', 'Content Saved', 'success');
            } else {
                const error = await response.json();
                this.showToast('Failed to save content: ' + error.error, 'Save Error', 'error');
            }
        } catch (error) {
            this.showToast('Failed to save content: ' + error.message, 'Save Error', 'error');
        }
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
        // Collapsible functionality removed - paste history is always visible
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

            // Limit to last 5 items, sorted by modified date (newest first)
            const sortedItems = data.items
                .sort((a, b) => new Date(b.modified) - new Date(a.modified))
                .slice(0, 5);

            sortedItems.forEach(item => {
                const fileItem = this.createPastedItem(item);
                pastedList.appendChild(fileItem);
            });
            
            this.updatePasteCount(sortedItems.length);
            
        } catch (error) {
            // Handle error silently
        }
    }

    updatePasteCount(count = null) {
        if (count === null) {
            // Get current count from DOM
            count = document.getElementById('pastedList').children.length;
        }
        document.getElementById('pasteCount').textContent = `(${count})`;
    }

    createPastedItem(item) {
        const div = document.createElement('div');
        div.className = 'file-item';

        const fileInfo = document.createElement('div');
        fileInfo.className = 'file-info';

        const icon = document.createElement('div');
        icon.className = 'file-icon';
        icon.innerHTML = item.name.includes('image') || item.name.match(/\.(jpg|jpeg|png|gif|bmp|webp)$/i) 
            ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21,15 16,10 5,21"></polyline></svg>' 
            : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"></path></svg>';

        const details = document.createElement('div');
        details.className = 'file-details';

        const fileName = document.createElement('div');
        fileName.className = 'file-name';
        fileName.textContent = item.name;
        fileName.title = item.name;

        const fileMeta = document.createElement('div');
        fileMeta.className = 'file-meta';
        fileMeta.textContent = `${this.formatFileSize(item.size)} • ${new Date(item.modified).toLocaleString()}`;

        details.appendChild(fileName);
        details.appendChild(fileMeta);

        fileInfo.appendChild(icon);
        fileInfo.appendChild(details);

        const actions = document.createElement('div');
        actions.className = 'file-actions';

        const viewBtn = this.createActionButton(
            'view',
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
            'View',
            () => this.openFileViewer(item)
        );
        actions.appendChild(viewBtn);

        const downloadBtn = this.createActionButton(
            'download',
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7,10 12,15 17,10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>',
            'Download',
            () => window.open(`/download/${item.path}`, '_blank')
        );
        actions.appendChild(downloadBtn);

        const deleteBtn = this.createActionButton(
            'delete',
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3,6 5,6 21,6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
            'Delete',
            async () => {
                if (confirm(`Are you sure you want to delete "${item.name}"?`)) {
                    await this.deleteItem(item.path);
                    await this.loadPastedContent();
                }
            }
        );
        actions.appendChild(deleteBtn);

        div.appendChild(fileInfo);
        div.appendChild(actions);

        return div;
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
        this.showLoading('Moving item...');
        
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
                    await this.loadFiles();
                    this.updateStats();
                    this.showToast(`Item moved successfully to /${result.newPath}`, 'Move Complete', 'success');
                } catch (parseError) {
                    await this.loadFiles();
                    this.updateStats();
                    this.showToast('Item moved successfully', 'Move Complete', 'success');
                }
            } else {
                const responseText = await response.text();
                let errorMessage = 'Failed to move item';
                
                try {
                    const errorData = JSON.parse(responseText);
                    errorMessage = 'Failed to move item: ' + errorData.error;
                } catch (jsonError) {
                    errorMessage = 'Failed to move item';
                }
                this.showToast(errorMessage, 'Move Error', 'error');
            }
        } catch (error) {
            this.showToast('Failed to move item: ' + error.message, 'Move Error', 'error');
        } finally {
            this.hideLoading();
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
let app;
document.addEventListener('DOMContentLoaded', () => {
    app = new ModernSlipstream();
});

// CSS for upload items (add to styles.css or inline)
const uploadStyles = `
.upload-item {
    background: var(--bg-elevated);
    border-radius: var(--border-radius);
    padding: var(--spacing-md);
    margin-bottom: var(--spacing-sm);
}

.upload-info {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--spacing-sm);
}

.upload-name {
    font-weight: 600;
    color: var(--text-primary);
}

.upload-size {
    font-size: 0.8rem;
    color: var(--text-muted);
}

.upload-progress {
    display: flex;
    align-items: center;
    gap: var(--spacing-md);
}

.upload-progress-bar {
    flex: 1;
    height: 6px;
    background: var(--bg-tertiary);
    border-radius: 3px;
    overflow: hidden;
}

.upload-progress-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--primary-color), var(--primary-dark));
    transition: width 0.3s ease;
}

.upload-status {
    font-size: 0.8rem;
    color: var(--text-secondary);
    min-width: 50px;
    text-align: right;
}

.upload-complete .upload-status {
    color: var(--primary-color);
}

.upload-error .upload-status {
    color: var(--danger-color);
}

@keyframes toastSlideOut {
    from {
        opacity: 1;
        transform: translateX(0);
    }
    to {
        opacity: 0;
        transform: translateX(100%);
    }
}
`;

// Add styles to document
const styleSheet = document.createElement('style');
styleSheet.textContent = uploadStyles;
document.head.appendChild(styleSheet);